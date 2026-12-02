import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Globe,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  Store,
  User
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { api } from '@/services/api';
import { ForgotPasswordModal } from '../../components/common/ForgotPasswordModal';
import { DISPLAY_FONT } from '../../components/common/amberUi';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api';
const WHATSAPP_URL = 'https://wa.me/919940415353?text=Hi%20Gojulex%2C%20I%20need%20help%20with%20Merchant%20Admin%20Login';

const homeFor = (user) =>
  user?.role === 'SUPER_ADMIN' ? '/super-admin' : user?.role === 'USER' ? '/' : '/admin';

const toStoreSlug = (name) =>
  String(name || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);

const scorePassword = (pw) => {
  if (!pw) return 0;
  let score = 0;
  if (pw.length >= 8) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw)) score += 1;
  if (/[^A-Za-z0-9]/.test(pw) || pw.length >= 12) score += 1;
  return score;
};

const LABEL_CLS = 'block text-xs font-semibold text-slate-700 mb-1';
const INPUT_CLS =
  'auth-input w-full h-10 pl-9 pr-3.5 rounded-xl text-sm font-medium transition focus:outline-none';
const ICON_CLS = 'w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none';
const PRIMARY_BTN_CLS =
  'auth-primary-btn w-full h-10 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer';

const GoogleMark = () => (
  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
  </svg>
);

const HandleAvailabilityPill = ({ state }) => {
  if (state === 'idle') return null;
  const styles = {
    checking: 'bg-slate-100 text-slate-600 border-slate-200',
    available: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    taken: 'bg-rose-50 text-rose-700 border-rose-200',
    error: 'bg-slate-100 text-slate-500 border-slate-200'
  }[state];
  const label = {
    checking: 'Checking…',
    available: 'Available',
    taken: 'Taken',
    error: 'Offline'
  }[state];
  return (
    <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium border ${styles}`}>
      <span
        className={`w-1.5 h-1.5 rounded-full ${
          state === 'available'
            ? 'bg-emerald-500'
            : state === 'taken'
              ? 'bg-rose-500'
              : state === 'checking'
                ? 'bg-amber-500 animate-pulse'
                : 'bg-slate-400'
        }`}
      />
      {label}
    </span>
  );
};

const PasswordStrengthMeter = ({ password }) => {
  const score = scorePassword(password);
  const colors = ['bg-slate-200', 'bg-rose-500', 'bg-amber-500', 'bg-sky-500', 'bg-emerald-600'];
  const labels = ['', 'Weak', 'Fair', 'Good', 'Strong'];
  if (!password) return null;
  return (
    <div className="pt-1 flex items-center gap-2">
      <div className="grid grid-cols-4 gap-1 flex-1">
        {[1, 2, 3, 4].map((level) => (
          <div
            key={level}
            className={`h-1 rounded-full transition-colors ${score >= level ? colors[score] : 'bg-slate-200'}`}
          />
        ))}
      </div>
      <span className="text-[11px] font-medium text-slate-600 shrink-0">{labels[score]}</span>
    </div>
  );
};

/**
 * Dedicated Merchant & Admin authentication page (/admin/login).
 * Renders a self-contained single-frame portal supporting sign-in, TOTP 2FA,
 * password recovery, Google OAuth, and store creation with live handle checks.
 */
export const AdminLoginPage = () => {
  const { loginAdmin, adoptBackendSession, googleSignIn, completeGoogleRedirect } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const initialTab = searchParams.get('mode') === 'signup' ? 'signup' : 'signin';
  const [authMode, setAuthMode] = useState(initialTab);

  // Sign-in state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [twoFactorToken, setTwoFactorToken] = useState(null);
  const [twoFaCode, setTwoFaCode] = useState('');
  const [showForgot, setShowForgot] = useState(false);

  // Create-store state
  const [regName, setRegName] = useState('');
  const [regStoreName, setRegStoreName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [handleCheck, setHandleCheck] = useState({ state: 'idle', message: '' });
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpVerified, setOtpVerified] = useState(false);
  const [signupTicket, setSignupTicket] = useState('');
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpCodeHint, setOtpCodeHint] = useState('');

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const storeSlug = toStoreSlug(regStoreName);

  // Changing email invalidates in-flight OTP verification
  useEffect(() => {
    setOtpSent(false);
    setOtpVerified(false);
    setOtpCode('');
    setSignupTicket('');
    setOtpCodeHint('');
  }, [regEmail]);

  // Live debounced handle availability check on Create Store tab
  useEffect(() => {
    if (authMode !== 'signup' || !storeSlug) {
      setHandleCheck({ state: 'idle', message: '' });
      return undefined;
    }
    setHandleCheck({ state: 'checking', message: '' });
    const timer = setTimeout(async () => {
      try {
        const res = await api.domains.checkHandle(storeSlug);
        if (res?.success) {
          setHandleCheck({ state: res.available ? 'available' : 'taken', message: res.message || '' });
        } else {
          setHandleCheck({ state: 'error', message: '' });
        }
      } catch {
        setHandleCheck({ state: 'error', message: '' });
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [authMode, storeSlug]);

  // Complete Google redirect flow if returning from Firebase redirect
  useEffect(() => {
    let cancelled = false;
    completeGoogleRedirect().then((res) => {
      if (!cancelled && res?.success) window.location.href = homeFor(res.user);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Complete server-side OAuth redirect (?oauth_token=... / ?oauth_error=...)
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('oauth_cancelled')) {
      window.history.replaceState({}, '', '/admin/login');
      return;
    }
    if (q.get('oauth_error')) {
      const oauthErr = q.get('oauth_error');
      setError(
        oauthErr === '2fa'
          ? 'This account has two-factor authentication enabled — please sign in with your email and password.'
          : oauthErr === 'unverified'
            ? 'Your OAuth provider could not confirm ownership of that email address. Please use email and password or Google.'
            : 'Sign-in was cancelled or could not be completed. Please try again or use email and password.'
      );
      window.history.replaceState({}, '', '/admin/login');
      return;
    }
    const token = q.get('oauth_token');
    if (token) {
      localStorage.setItem('gojulex_jwt_token', token);
      fetch(`${API_BASE_URL}/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
        .then((r) => r.json())
        .then((res) => {
          const u = res.user || res.data;
          if (u) {
            localStorage.setItem('gojulex_auth_user', JSON.stringify({ ...u, avatar: u.avatarUrl }));
            window.location.href = homeFor(u);
          } else {
            window.location.href = '/admin/login?oauth_error=1';
          }
        })
        .catch(() => {});
    }
  }, []);

  const switchMode = (nextMode) => {
    setAuthMode(nextMode);
    setError('');
    setTwoFactorToken(null);
    setTwoFaCode('');
  };

  const handleSignIn = async (e) => {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password.trim()) {
      setError('Please enter your email address and password.');
      return;
    }
    setLoading(true);
    try {
      const result = await loginAdmin(email.trim(), password);
      if (result?.requiresTwoFactor) {
        setTwoFactorToken(result.twoFactorToken);
        setTwoFaCode('');
        setLoading(false);
        return;
      }
      if (result?.success) {
        navigate(homeFor(result.user));
        return;
      }
      setError(result?.message || 'Invalid credentials. Please check your email and password.');
    } catch {
      setError('Unable to reach the authentication server. Please try again.');
    }
    setLoading(false);
  };

  const handleTwoFactorSignIn = async (e) => {
    e.preventDefault();
    setError('');
    const clean = twoFaCode.replace(/\D/g, '');
    if (clean.length !== 6) {
      setError('Enter the 6-digit code from your authenticator app.');
      return;
    }
    setLoading(true);
    try {
      const res = await api.auth.login2fa(twoFactorToken, clean);
      if (res?.success && res.token) {
        adoptBackendSession(res);
        window.location.href = homeFor(res.user);
        return;
      }
      setError(res?.message || 'That code was not accepted. Please try again.');
      if (res?.message?.toLowerCase().includes('expired')) setTwoFactorToken(null);
    } catch {
      setError('Unable to reach the authentication server. Please try again.');
    }
    setLoading(false);
  };

  const handleGoogle = async () => {
    setError('');
    setLoading(true);
    const res = await googleSignIn();
    if (res?.redirecting) return;
    if (res?.success) {
      navigate(homeFor(res.user));
      return;
    }
    if (!res?.cancelled) {
      setError(res?.message || 'Google sign-in failed.');
    }
    setLoading(false);
  };

  const sendOtp = async () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(regEmail.trim())) {
      setError('Please enter a valid business email address first.');
      return;
    }
    setOtpBusy(true);
    setError('');
    try {
      const res = await api.auth.sendOtp(regEmail.trim());
      if (res?.success) {
        if (res.alreadyVerified) {
          setOtpVerified(true);
          setOtpSent(false);
        } else {
          setOtpSent(true);
          setOtpVerified(false);
          setOtpCode('');
          setSignupTicket('');
        }
        if (res.devCode) setOtpCodeHint(res.devCode);
      } else {
        setError(res?.message || 'Could not send the verification code.');
      }
    } catch {
      setError('Could not send the verification code.');
    } finally {
      setOtpBusy(false);
    }
  };

  const verifyOtp = async () => {
    if (otpCode.trim().length !== 6) {
      setError('Enter the 6-digit verification code sent to your email.');
      return;
    }
    setOtpBusy(true);
    setError('');
    try {
      const res = await api.auth.verifyOtp(regEmail.trim(), otpCode.trim());
      if (res?.success && res.signupTicket) {
        setSignupTicket(res.signupTicket);
        setOtpVerified(true);
      } else {
        setError(res?.message || 'Incorrect verification code.');
      }
    } catch {
      setError('Could not verify the code.');
    } finally {
      setOtpBusy(false);
    }
  };

  const handleSignUp = async (e) => {
    e.preventDefault();
    setError('');
    if (!regName.trim() || !regEmail.trim() || !regPassword.trim() || !regStoreName.trim()) {
      setError('Please fill in your name, store name, business email, and password.');
      return;
    }
    if (!otpVerified) {
      setError('Please verify your email address with the 6-digit code before creating your store.');
      return;
    }
    setLoading(true);
    try {
      const backend = await api.auth.signupStore({
        name: regName.trim(),
        email: regEmail.trim(),
        password: regPassword,
        storeName: regStoreName.trim(),
        category: 'Custom E-Commerce Store',
        signupTicket
      });
      if (!backend?.success) {
        if (backend?.needsVerification) {
          setOtpVerified(false);
          setOtpSent(false);
          setSignupTicket('');
        }
        setError(backend?.message || 'Could not create your store. Please try again.');
        setLoading(false);
        return;
      }
      localStorage.setItem('gojulex_jwt_token', backend.token);
      adoptBackendSession(backend);
      navigate(homeFor(backend.user));
    } catch {
      setError('Unable to reach the server while creating your store.');
      setLoading(false);
    }
  };

  const headingTitle =
    authMode === 'signin'
      ? twoFactorToken
        ? 'Two-factor verification'
        : 'Sign in to Merchant Console'
      : 'Create your merchant store';

  const headingSubtitle =
    authMode === 'signin'
      ? twoFactorToken
        ? 'Enter the 6-digit code from your authenticator app.'
        : 'Access orders, inventory, invoices, and storefront settings.'
      : 'Launch your 0% commission storefront in minutes.';

  return (
    <div className="admin-auth-shell min-h-screen flex items-center justify-center p-4 sm:p-6 relative font-sans antialiased">
      {/* Subtle architectural dot-grid background */}
      <div
        className="pointer-events-none fixed inset-0 opacity-70"
        style={{
          backgroundImage: 'radial-gradient(circle at 1px 1px, rgba(15, 23, 42, 0.05) 1px, transparent 0)',
          backgroundSize: '24px 24px'
        }}
        aria-hidden="true"
      />
      <div
        className="pointer-events-none fixed inset-x-0 top-0 h-72"
        style={{
          background: 'radial-gradient(ellipse 70% 100% at 50% 0%, rgba(212, 160, 23, 0.07) 0%, transparent 75%)'
        }}
        aria-hidden="true"
      />

      {/* Single Self-Contained Frame */}
      <main className="relative z-10 w-full max-w-[440px]">
        <div className="auth-card rounded-2xl p-6 sm:p-7 space-y-5">
          {/* Card Header Bar */}
          <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <Link to="/" className="inline-flex items-center gap-2 group" aria-label="Gojulex Home">
              <img
                src="/images/go-julex-logo.png"
                alt="Gojulex"
                className="h-7 w-auto object-contain transition-opacity group-hover:opacity-80"
              />
              <span className="text-slate-300 text-xs">/</span>
              <span className="text-xs font-medium text-slate-500">Merchant Console</span>
            </Link>
            <Link
              to="/"
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Home</span>
            </Link>
          </div>

          {/* Heading */}
          <div className="space-y-1">
            <h1 className="text-xl font-bold tracking-tight text-slate-900" style={DISPLAY_FONT}>
              {headingTitle}
            </h1>
            <p className="text-[13px] text-slate-500 leading-snug">{headingSubtitle}</p>
          </div>

          {/* Segmented Mode Switcher */}
          {!twoFactorToken && (
            <div
              className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 border border-slate-200/80"
              role="tablist"
              aria-label="Authentication mode"
            >
              {[
                ['signin', 'Sign In'],
                ['signup', 'Create Store']
              ].map(([m, label]) => {
                const active = authMode === m;
                return (
                  <button
                    key={m}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => switchMode(m)}
                    className={`py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}

          {/* Error Alert */}
          {error && (
            <div
              className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2"
              role="alert"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span className="leading-relaxed">{error}</span>
            </div>
          )}

          {authMode === 'signin' ? (
            twoFactorToken ? (
              <form onSubmit={handleTwoFactorSignIn} className="space-y-3.5">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 shrink-0 text-slate-700 mt-0.5" />
                  <span className="text-slate-600 leading-relaxed">
                    Credentials verified for <strong className="text-slate-900">{email.trim()}</strong>.
                  </span>
                </div>

                <div>
                  <label htmlFor="auth-2fa" className={LABEL_CLS}>
                    Authenticator Code
                  </label>
                  <div className="relative">
                    <Lock className={ICON_CLS} />
                    <input
                      id="auth-2fa"
                      type="text"
                      inputMode="numeric"
                      autoFocus
                      maxLength={6}
                      required
                      value={twoFaCode}
                      onChange={(e) => setTwoFaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="000000"
                      className={`${INPUT_CLS} font-mono text-base font-semibold tracking-[0.35em]`}
                    />
                  </div>
                </div>

                <button type="submit" disabled={loading} className={PRIMARY_BTN_CLS}>
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Verifying…</span>
                    </>
                  ) : (
                    <>
                      <span>Verify &amp; Continue</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setTwoFactorToken(null);
                    setTwoFaCode('');
                    setError('');
                  }}
                  className="w-full py-1 text-xs font-medium text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
                >
                  ← Use a different account
                </button>
              </form>
            ) : (
              <form onSubmit={handleSignIn} className="space-y-3.5">
                <div>
                  <label htmlFor="admin-email" className={LABEL_CLS}>
                    Email address
                  </label>
                  <div className="relative">
                    <Mail className={ICON_CLS} />
                    <input
                      id="admin-email"
                      type="email"
                      required
                      autoFocus
                      autoComplete="username"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@company.com"
                      className={INPUT_CLS}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="admin-password" className="text-xs font-semibold text-slate-700">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => setShowForgot(true)}
                      className="text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline transition-colors cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className={ICON_CLS} />
                    <input
                      id="admin-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className={`${INPUT_CLS} pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button type="submit" disabled={loading} className={PRIMARY_BTN_CLS}>
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Signing in…</span>
                    </>
                  ) : (
                    <>
                      <span>Sign in</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>

                <div className="relative py-0.5">
                  <div className="absolute inset-0 flex items-center">
                    <div className="w-full border-t border-slate-200" />
                  </div>
                  <div className="relative flex justify-center">
                    <span className="bg-white px-2.5 text-[10px] font-medium uppercase tracking-wider text-slate-400">
                      Or
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleGoogle}
                  disabled={loading}
                  className="w-full h-10 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 text-xs font-semibold text-slate-700 flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <GoogleMark />
                  <span>Continue with Google</span>
                </button>
              </form>
            )
          ) : (
            <form onSubmit={handleSignUp} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="reg-name" className={LABEL_CLS}>
                    Full name
                  </label>
                  <div className="relative">
                    <User className={ICON_CLS} />
                    <input
                      id="reg-name"
                      type="text"
                      required
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      placeholder="Aarav Sharma"
                      className={INPUT_CLS}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="reg-store" className="text-xs font-semibold text-slate-700">
                      Store name
                    </label>
                    <HandleAvailabilityPill state={handleCheck.state} />
                  </div>
                  <div className="relative">
                    <Store className={ICON_CLS} />
                    <input
                      id="reg-store"
                      type="text"
                      required
                      value={regStoreName}
                      onChange={(e) => setRegStoreName(e.target.value)}
                      placeholder="Solstice"
                      className={INPUT_CLS}
                    />
                  </div>
                </div>
              </div>

              {storeSlug && (
                <p className="flex items-center gap-1.5 text-[11px] font-mono text-slate-500 -mt-1">
                  <Globe className="w-3 h-3 text-slate-400 shrink-0" />
                  <span className="truncate">
                    https://<strong className="text-slate-900">{storeSlug}</strong>.go.julex.shop
                  </span>
                </p>
              )}

              <div>
                <label htmlFor="reg-email" className={LABEL_CLS}>
                  Work email
                </label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Mail className={ICON_CLS} />
                    <input
                      id="reg-email"
                      type="email"
                      required
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="founder@yourbrand.in"
                      className={INPUT_CLS}
                    />
                  </div>
                  {!otpVerified && !otpSent && (
                    <button
                      type="button"
                      onClick={sendOtp}
                      disabled={otpBusy}
                      className="h-10 px-3 rounded-xl bg-slate-100 hover:bg-slate-200/80 border border-slate-200 text-slate-700 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 shrink-0"
                    >
                      {otpBusy ? 'Sending…' : 'Send OTP'}
                    </button>
                  )}
                </div>

                {otpSent && !otpVerified && (
                  <div className="mt-2 space-y-1">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/[^0-9]/g, ''))}
                        placeholder="6-digit code"
                        aria-label="Email verification code"
                        className="auth-input w-28 h-9 px-2.5 rounded-lg font-mono text-xs font-semibold tracking-widest text-center focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={verifyOtp}
                        disabled={otpBusy}
                        className="auth-secondary-btn h-9 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                      >
                        {otpBusy ? 'Checking…' : 'Verify'}
                      </button>
                      <button
                        type="button"
                        onClick={sendOtp}
                        disabled={otpBusy}
                        className="text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                      >
                        Resend
                      </button>
                    </div>
                    {otpCodeHint && (
                      <p className="text-[11px] font-mono text-slate-600">Dev code: {otpCodeHint}</p>
                    )}
                  </div>
                )}

                {otpVerified && (
                  <p className="mt-1.5 text-[11px] font-semibold text-emerald-700 inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Email verified</span>
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="reg-password" className={LABEL_CLS}>
                  Password
                </label>
                <div className="relative">
                  <Lock className={ICON_CLS} />
                  <input
                    id="reg-password"
                    type={showRegPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    className={`${INPUT_CLS} pr-10`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegPassword((v) => !v)}
                    aria-label={showRegPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
                  >
                    {showRegPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                <PasswordStrengthMeter password={regPassword} />
              </div>

              <button type="submit" disabled={loading} className={PRIMARY_BTN_CLS}>
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Creating store…</span>
                  </>
                ) : (
                  <>
                    <span>Create store</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              <div className="relative py-0.5">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-slate-200" />
                </div>
                <div className="relative flex justify-center">
                  <span className="bg-white px-2.5 text-[10px] font-medium uppercase tracking-wider text-slate-400">
                    Or
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleGoogle}
                disabled={loading}
                className="w-full h-10 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 hover:border-slate-300 text-xs font-semibold text-slate-700 flex items-center justify-center gap-2.5 transition-colors cursor-pointer disabled:opacity-60"
              >
                <GoogleMark />
                <span>Continue with Google</span>
              </button>
            </form>
          )}

          {/* Card Footer */}
          <div className="pt-3.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              <span>TLS Encrypted • Tenant Isolated</span>
            </span>
            <div className="flex items-center gap-3">
              <Link to="/plans" className="font-medium text-slate-600 hover:text-slate-900 hover:underline">
                Plans
              </Link>
              <a
                href={WHATSAPP_URL}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-slate-600 hover:text-slate-900 hover:underline"
              >
                Support
              </a>
            </div>
          </div>
        </div>
      </main>

      <ForgotPasswordModal
        open={showForgot}
        onClose={() => setShowForgot(false)}
        initialEmail={email}
        onResetSuccess={(resetEmail) => {
          setEmail(resetEmail);
          setPassword('');
          setAuthMode('signin');
        }}
      />
    </div>
  );
};
