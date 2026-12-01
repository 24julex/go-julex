import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { api } from '@/services/api';
import { ForgotPasswordModal } from './ForgotPasswordModal';
import { Lock, Mail, ArrowRight, AlertCircle, Loader2, Store, User, ShieldCheck, X } from 'lucide-react';

// ============================================================================
// UNIFIED SIGN IN / CREATE STORE MODAL — the one auth entry point for the
// platform landing page (and /admin/login, which renders the same landing).
// Handles email+password, TOTP second step, email-OTP store sign-up, Google
// sign-in, Google/OAuth return redirects and forgot-password.
// ============================================================================

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api';
// Landing console per role — customers (USER) go to the storefront home,
// never the merchant console.
const homeFor = (user) =>
  user?.role === 'SUPER_ADMIN' ? '/super-admin' : user?.role === 'USER' ? '/' : '/admin';

const FIELD = 'lp-field w-full pl-10 pr-3.5 py-2.5 bg-white border border-brand-gold/30 rounded-xl text-slate-900 text-sm font-medium placeholder:text-slate-400 focus:outline-none focus:border-brand-gold focus:ring-4 focus:ring-brand-gold/15 transition';
const LABEL = 'text-xs font-extrabold uppercase tracking-wider text-[#735A36] block mb-1.5';
const ICON = 'w-4 h-4 text-[#A68F74] absolute left-3.5 top-1/2 -translate-y-1/2';
const PRIMARY = 'lp-gold-btn w-full py-3.5 rounded-xl text-white font-extrabold text-sm flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer';

export const AuthModal = ({ open, mode = 'signin', initialStoreName = '', onClose }) => {
  const { loginAdmin, adoptBackendSession, googleSignIn, completeGoogleRedirect } = useAuth();
  const navigate = useNavigate();

  const [authMode, setAuthMode] = useState(mode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [twoFactorToken, setTwoFactorToken] = useState(null);
  const [twoFaCode, setTwoFaCode] = useState('');
  const [showForgot, setShowForgot] = useState(false);

  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regStoreName, setRegStoreName] = useState(initialStoreName);
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [otpVerified, setOtpVerified] = useState(false);
  const [signupTicket, setSignupTicket] = useState(''); // 30-min proof of email verification, required by signup-store
  const [otpBusy, setOtpBusy] = useState(false);
  const [otpCodeHint, setOtpCodeHint] = useState('');

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Parent decides which tab opens (Sign In vs Start Store)
  useEffect(() => { if (open) { setAuthMode(mode); setError(''); } }, [open, mode]);
  useEffect(() => { if (open && initialStoreName) setRegStoreName(initialStoreName); }, [open, initialStoreName]);
  // Changing the sign-up email invalidates an in-flight verification
  useEffect(() => { setOtpSent(false); setOtpVerified(false); setOtpCode(''); setSignupTicket(''); }, [regEmail]);

  // Returning from the Google full-page redirect — finish the sign-in
  useEffect(() => {
    let cancelled = false;
    completeGoogleRedirect().then((res) => {
      if (!cancelled && res?.success) window.location.href = homeFor(res.user);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Real-OAuth callback: backend redirects back with ?oauth_token=...
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('oauth_cancelled')) { window.history.replaceState({}, '', '/admin/login'); return; }
    if (q.get('oauth_error')) {
      const oauthErr = q.get('oauth_error');
      setError(oauthErr === '2fa'
        ? 'This account has two-factor authentication enabled — please sign in with your email and password.'
        : oauthErr === 'unverified'
          ? 'Microsoft could not confirm ownership of that email address, so we cannot sign you in with it. Please use your email and password or Google instead.'
          : 'Sign-in was cancelled or could not be completed. Please try again or use email and password.');
      window.history.replaceState({}, '', '/admin/login');
      return;
    }
    const t = q.get('oauth_token');
    if (t) {
      localStorage.setItem('gojulex_jwt_token', t);
      fetch(`${API_BASE_URL}/auth/me`, { headers: { Authorization: `Bearer ${t}` } })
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

  if (!open && !showForgot) return null;

  const switchMode = (m) => { setAuthMode(m); setError(''); setTwoFactorToken(null); setTwoFaCode(''); };
  const close = () => { setError(''); onClose && onClose(); };

  const handleSignIn = async (e) => {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password.trim()) { setError('Please enter your email address and password.'); return; }
    setLoading(true);
    try {
      const result = await loginAdmin(email.trim(), password);
      if (result?.requiresTwoFactor) {
        setTwoFactorToken(result.twoFactorToken); setTwoFaCode(''); setLoading(false);
        return;
      }
      if (result?.success) { navigate(homeFor(result.user)); return; }
      setError(result?.message || 'Invalid credentials. Please verify your email and password.');
    } catch (err) {
      setError('Authentication connection error.');
    }
    setLoading(false);
  };

  const handleTwoFactorSignIn = async (e) => {
    e.preventDefault();
    setError('');
    const clean = twoFaCode.replace(/\D/g, '');
    if (clean.length !== 6) { setError('Enter the 6-digit code from your authenticator app.'); return; }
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
    } catch (err) {
      setError('Authentication connection error.');
    }
    setLoading(false);
  };

  const handleGoogle = async () => {
    setLoading(true);
    const res = await googleSignIn();
    if (res?.redirecting) return; // full-page Google redirect in progress
    if (res?.success) navigate(homeFor(res.user));
    else if (!res?.cancelled) setError(res?.message || 'Google sign-in failed.');
    setLoading(false);
  };

  const sendOtp = async () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(regEmail.trim())) { setError('Please enter a valid email address first.'); return; }
    setOtpBusy(true); setError('');
    try {
      const res = await api.auth.sendOtp(regEmail.trim());
      if (res?.success) {
        // The server never reports whether an address is registered; a fresh code is always sent.
        if (res.alreadyVerified) { setOtpVerified(true); setOtpSent(false); }
        else { setOtpSent(true); setOtpVerified(false); setOtpCode(''); setSignupTicket(''); }
        if (res.devCode) setOtpCodeHint(res.devCode);
      } else {
        setError(res?.message || 'Could not send the code.');
      }
    } catch (e2) {
      setError('Could not send the verification code.');
    } finally { setOtpBusy(false); }
  };

  const verifyOtp = async () => {
    if (otpCode.trim().length !== 6) { setError('Enter the 6-digit code from your email.'); return; }
    setOtpBusy(true); setError('');
    try {
      const res = await api.auth.verifyOtp(regEmail.trim(), otpCode.trim());
      if (res?.success && res.signupTicket) { setSignupTicket(res.signupTicket); setOtpVerified(true); }
      else setError(res?.message || 'Incorrect code.');
    } catch (e2) {
      setError('Could not verify the code.');
    } finally { setOtpBusy(false); }
  };

  const handleSignUp = async (e) => {
    e.preventDefault();
    setError('');
    if (!regEmail.trim() || !regPassword.trim() || !regStoreName.trim()) {
      setError('Please fill in your name, business email, store name, and password.');
      return;
    }
    if (!otpVerified) { setError('Please verify your email with the OTP code before creating your store.'); return; }
    setLoading(true);
    try {
      // Real account: tenant + owner user in the backend database
      const backend = await api.auth.signupStore({
        name: regName.trim() || regEmail.split('@')[0],
        email: regEmail.trim(),
        password: regPassword,
        storeName: regStoreName.trim(),
        category: 'Custom E-Commerce Store',
        signupTicket
      });
      if (!backend?.success) {
        if (backend?.needsVerification) { setOtpVerified(false); setOtpSent(false); setSignupTicket(''); }
        setError(backend?.message || 'Could not create your store. Please try again.');
        setLoading(false);
        return;
      }
      localStorage.setItem('gojulex_jwt_token', backend.token);
      adoptBackendSession(backend);
      navigate(homeFor(backend.user));
    } catch (err) {
      setError('Store creation connection error.');
      setLoading(false);
    }
  };

  const spinner = (label) => (<><Loader2 className="w-4 h-4 animate-spin" /> {label}</>);

  return (
    <>
      {open && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#1F1608]/50 backdrop-blur-md animate-fade-in overflow-y-auto" role="dialog" aria-modal="true" aria-label={authMode === 'signin' ? 'Sign in' : 'Create your store'}>
          <div className="relative w-full max-w-md lp-glass-card-popular rounded-3xl p-6 sm:p-8 space-y-5 my-auto">
            <button type="button" onClick={close} aria-label="Close" className="absolute top-5 right-5 p-2 rounded-xl bg-white/90 hover:bg-amber-50 text-[#4E391A] border border-amber-200 transition cursor-pointer">
              <X className="w-4 h-4" />
            </button>

            <div className="text-center space-y-1.5">
              <img src="/images/go-julex-logo.png" alt="Gojulex" className="h-14 w-auto mx-auto" />
              <p className="text-xs font-semibold text-[#5C4524]">
                {authMode === 'signin' ? 'Welcome back — sign in to your store' : 'Launch your 0% commission direct-to-consumer store'}
              </p>
            </div>

            <div className="grid grid-cols-2 p-1 rounded-2xl bg-white/80 border border-amber-200 text-sm font-bold">
              {[['signin', 'Sign In'], ['signup', 'Create Store']].map(([m, label]) => (
                <button key={m} type="button" onClick={() => switchMode(m)} className={`py-2 rounded-xl transition cursor-pointer ${authMode === m ? 'bg-gradient-to-r from-[#D88914] to-[#B87309] text-white shadow-md' : 'text-[#685233] hover:text-[#1F1608]'}`}>
                  {label}
                </button>
              ))}
            </div>

            {error && (
              <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-300 text-rose-800 text-xs font-semibold flex items-center gap-2 animate-shake" role="alert">
                <AlertCircle className="w-4 h-4 shrink-0" /><span>{error}</span>
              </div>
            )}

            {authMode === 'signin' ? (
              twoFactorToken ? (
                <form onSubmit={handleTwoFactorSignIn} className="space-y-4 text-left">
                  <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs flex items-start gap-2">
                    <ShieldCheck className="w-4 h-4 shrink-0 text-brand-amber mt-0.5" />
                    <span className="text-[#4E391A]">Password accepted for <strong>{email.trim()}</strong>. Enter the 6-digit code from your authenticator app to finish signing in.</span>
                  </div>
                  <div>
                    <label className={LABEL}>Authenticator Code</label>
                    <div className="relative">
                      <Lock className={ICON} />
                      <input type="text" inputMode="numeric" autoFocus maxLength={6} required value={twoFaCode}
                        onChange={(e) => setTwoFaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="••••••" className={`${FIELD} text-lg font-mono font-bold tracking-[0.35em]`} />
                    </div>
                  </div>
                  <button type="submit" disabled={loading} className={PRIMARY}>
                    {loading ? spinner('Verifying code...') : <>Verify &amp; Enter Dashboard <ArrowRight className="w-4 h-4" /></>}
                  </button>
                  <button type="button" onClick={() => { setTwoFactorToken(null); setTwoFaCode(''); setError(''); }} className="w-full text-[11px] font-bold text-[#8C7654] hover:text-[#3C2607] transition cursor-pointer">
                    ← Back to sign in
                  </button>
                </form>
              ) : (
                <form onSubmit={handleSignIn} className="space-y-4 text-left">
                  <div>
                    <label htmlFor="auth-email" className={LABEL}>Email Address</label>
                    <div className="relative">
                      <Mail className={ICON} />
                      <input id="auth-email" type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Enter email address" className={FIELD} />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="auth-password" className={LABEL}>Password</label>
                    <div className="relative">
                      <Lock className={ICON} />
                      <input id="auth-password" type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" className={FIELD} />
                    </div>
                    <button type="button" onClick={() => setShowForgot(true)} className="mt-1.5 text-[11px] font-bold text-brand-amber hover:underline transition cursor-pointer">
                      Forgot password?
                    </button>
                  </div>
                  <button type="submit" disabled={loading} className={PRIMARY}>
                    {loading ? spinner('Verifying...') : <>Enter Cloud Dashboard <ArrowRight className="w-4 h-4" /></>}
                  </button>

                  <div className="relative my-3">
                    <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-amber-200" /></div>
                    <div className="relative flex justify-center"><span className="bg-[#FFF9ED] px-3 text-[#8C7654] text-[10px] font-bold uppercase tracking-widest">Or Continue With</span></div>
                  </div>
                  <button type="button" onClick={handleGoogle} disabled={loading} className="w-full p-2.5 rounded-xl bg-white hover:bg-amber-50 border border-amber-200 text-xs font-bold text-slate-900 flex items-center justify-center gap-2 transition cursor-pointer">
                    <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                    </svg>
                    <span>Google</span>
                  </button>
                </form>
              )
            ) : (
              <form onSubmit={handleSignUp} className="space-y-3.5 text-left">
                <div>
                  <label htmlFor="reg-name" className={LABEL}>Your Full Name</label>
                  <div className="relative"><User className={ICON} />
                    <input id="reg-name" type="text" required value={regName} onChange={(e) => setRegName(e.target.value)} placeholder="Enter your full name" className={FIELD} />
                  </div>
                </div>
                <div>
                  <label htmlFor="reg-store" className={LABEL}>Store / Brand Name</label>
                  <div className="relative"><Store className={ICON} />
                    <input id="reg-store" type="text" required value={regStoreName} onChange={(e) => setRegStoreName(e.target.value)} placeholder="Enter your brand name" className={FIELD} />
                  </div>
                </div>
                <div>
                  <label htmlFor="reg-email" className={LABEL}>Email Address</label>
                  <div className="relative"><Mail className={ICON} />
                    <input id="reg-email" type="email" required value={regEmail} onChange={(e) => setRegEmail(e.target.value)} placeholder="Enter email address" className={FIELD} />
                  </div>
                  <div className="mt-2 space-y-2">
                    {!otpVerified ? (
                      !otpSent ? (
                        <button type="button" onClick={sendOtp} disabled={otpBusy} className="px-3 py-1.5 rounded-xl bg-white hover:bg-amber-50 border border-amber-300 text-brand-brown text-[11px] font-bold transition cursor-pointer disabled:opacity-60">
                          {otpBusy ? 'Sending…' : 'Verify Email (Send Code)'}
                        </button>
                      ) : (
                        <div className="space-y-2">
                          <div className="flex items-center gap-2">
                            <input type="text" inputMode="numeric" maxLength={6} value={otpCode} onChange={(e) => setOtpCode(e.target.value.replace(/[^0-9]/g, ''))} placeholder="6-digit code"
                              className="lp-field w-32 px-3 py-1.5 bg-white border border-brand-gold/30 rounded-xl font-mono font-bold tracking-widest text-center text-slate-900 focus:outline-none focus:border-brand-gold" />
                            <button type="button" onClick={verifyOtp} disabled={otpBusy} className="px-3 py-1.5 rounded-xl bg-brand-brown hover:bg-brand-dark text-white text-[11px] font-bold transition cursor-pointer disabled:opacity-60">
                              {otpBusy ? 'Checking…' : 'Verify Code'}
                            </button>
                            <button type="button" onClick={sendOtp} disabled={otpBusy} className="text-[10px] font-bold text-[#8C7654] hover:text-brand-brown cursor-pointer">Resend</button>
                          </div>
                          {otpCodeHint && <p className="text-[10px] font-mono text-amber-700">Dev code: {otpCodeHint}</p>}
                        </div>
                      )
                    ) : (
                      <p className="text-[11px] font-bold text-emerald-700 flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> Email verified</p>
                    )}
                  </div>
                </div>
                <div>
                  <label htmlFor="reg-password" className={LABEL}>Password</label>
                  <div className="relative"><Lock className={ICON} />
                    <input id="reg-password" type="password" required minLength={8} autoComplete="new-password" value={regPassword} onChange={(e) => setRegPassword(e.target.value)} placeholder="At least 8 characters" className={FIELD} />
                  </div>
                </div>
                <button type="submit" disabled={loading} className={PRIMARY}>
                  {loading ? spinner('Launching Store...') : <>Create Store &amp; Launch <ArrowRight className="w-4 h-4" /></>}
                </button>

                <div className="relative my-3">
                  <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-amber-200" /></div>
                  <div className="relative flex justify-center"><span className="bg-[#FFF9ED] px-3 text-[#8C7654] text-[10px] font-bold uppercase tracking-widest">Or Continue With</span></div>
                </div>
                <button type="button" onClick={handleGoogle} disabled={loading} className="w-full p-2.5 rounded-xl bg-white hover:bg-amber-50 border border-amber-200 text-xs font-bold text-slate-900 flex items-center justify-center gap-2 transition cursor-pointer">
                  <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                  </svg>
                  <span>Continue with Google</span>
                </button>
                <p className="text-[10px] text-[#8C7654] text-center">
                  Google creates your store instantly — no email verification code needed.
                </p>
              </form>
            )}
          </div>
        </div>
      )}

      <ForgotPasswordModal
        open={showForgot}
        onClose={() => setShowForgot(false)}
        initialEmail={email}
        onResetSuccess={(resetEmail) => { setEmail(resetEmail); setPassword(''); setAuthMode('signin'); }}
      />
    </>
  );
};
