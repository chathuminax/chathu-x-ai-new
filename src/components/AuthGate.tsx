import { useEffect, useRef, useState } from 'react';
import {
  ConfirmationResult,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signInWithPopup,
} from 'firebase/auth';
import { ArrowRight, Phone, ShieldCheck } from 'lucide-react';
import { auth, googleProvider } from '../firebase.ts';

interface AuthGateProps {
  onOpenAdmin: () => void;
}

function mapFirebaseAuthError(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: string }).code) : '';
  if (code === 'auth/popup-closed-by-user') {
    return 'Google sign-in popup was closed. Please try again.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Popup was blocked by your browser. Please allow popups and try again.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Phone OTP sign-in is not enabled yet. Enable Phone Authentication in Firebase Console (Authentication > Sign-in method > Phone).';
  }
  if (code === 'auth/invalid-phone-number') {
    return 'Enter a valid phone number with country code (example: +94771234567).';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many OTP attempts. Please wait a few minutes and try again.';
  }
  if (code === 'auth/invalid-verification-code') {
    return 'Invalid OTP code. Check the 6-digit SMS code and try again.';
  }
  if (code === 'auth/code-expired') {
    return 'OTP code expired. Request a new verification code.';
  }
  if (code === 'auth/captcha-check-failed' || code === 'auth/missing-app-credential') {
    return 'Verification check failed. Refresh the page and make sure this domain is authorized in Firebase Console.';
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'Sign-in failed. Please try again.';
}

export function AuthGate({ onOpenAdmin }: AuthGateProps) {
  const [method, setMethod] = useState<'google' | 'phone'>('phone');
  const [phoneInput, setPhoneInput] = useState('+94 ');
  const [otpCode, setOtpCode] = useState('');
  const [confirmation, setConfirmation] = useState<ConfirmationResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const recaptchaRef = useRef<RecaptchaVerifier | null>(null);

  useEffect(() => {
    return () => {
      recaptchaRef.current?.clear();
      recaptchaRef.current = null;
    };
  }, []);

  const handleGoogleSignIn = async () => {
    setError(null);
    setStatusNote(null);
    setBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusNote(null);

    const normalized = phoneInput.replace(/[\s()-]/g, '');
    if (!/^\+[1-9]\d{7,14}$/.test(normalized)) {
      setError('Enter your number with country code (example: +94771234567).');
      return;
    }

    setBusy(true);
    try {
      if (recaptchaRef.current) {
        recaptchaRef.current.clear();
        recaptchaRef.current = null;
      }
      const verifier = new RecaptchaVerifier(auth, 'chathux-recaptcha-container', {
        size: 'invisible',
      });
      recaptchaRef.current = verifier;
      const result = await signInWithPhoneNumber(auth, normalized, verifier);
      setConfirmation(result);
      setStatusNote(`OTP code sent to ${normalized}`);
    } catch (err) {
      recaptchaRef.current?.clear();
      recaptchaRef.current = null;
      setError(mapFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmation) return;
    setError(null);
    setBusy(true);
    try {
      await confirmation.confirm(otpCode.trim());
    } catch (err) {
      setError(mapFirebaseAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col">
      <header className="h-16 border-b border-slate-800 px-6 lg:px-8 flex items-center justify-between gap-8 bg-[#0D131F] shrink-0">
        <span className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 font-display">
          ChathuX AI
        </span>
        <div className="shrink-0">
          <button
            type="button"
            onClick={onOpenAdmin}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-700 bg-[#0B0F17] hover:border-slate-500 text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-blue-400" />
            <span>Admin Access</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-md space-y-8">
          <div className="space-y-2 text-center">
            <h1 className="text-3xl font-bold tracking-tight text-white font-display">
              Sign in to ChathuX AI
            </h1>
            <p className="text-sm text-slate-400">
              Fast AI chat and ChathuX Flash Lite (Girl Mode). Continue with your phone OTP or Google account.
            </p>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#111827] p-6 space-y-6">
            {/* Primary Google Sign-In */}
            <button
              type="button"
              disabled={busy}
              onClick={handleGoogleSignIn}
              className="w-full h-11 px-4 rounded-lg bg-white hover:bg-slate-100 disabled:opacity-60 text-sm font-semibold text-slate-900 inline-flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              <span>Continue with Google</span>
            </button>

            <div className="flex items-center gap-3 text-xs text-slate-500">
              <div className="h-px flex-1 bg-slate-800" />
              <span>or phone OTP</span>
              <div className="h-px flex-1 bg-slate-800" />
            </div>

            {/* Phone OTP Sign-In */}
            {!confirmation ? (
              <form onSubmit={handleSendOtp} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="otp-phone" className="block text-xs font-medium text-slate-300">
                    Mobile Number (with country code)
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="otp-phone"
                      type="tel"
                      required
                      value={phoneInput}
                      onFocus={() => setMethod('phone')}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder="+94 77 123 4567"
                      className="w-full h-11 pl-10 pr-3.5 rounded-lg bg-[#0B0F17] border border-slate-700/80 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500 tabular-nums"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full h-11 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-sm font-medium text-white inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <span>{busy && method === 'phone' ? 'Sending OTP...' : 'Send OTP Code'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </form>
            ) : (
              <form onSubmit={handleVerifyOtp} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="otp-code" className="block text-xs font-medium text-slate-300">
                    Enter 6-digit OTP Code
                  </label>
                  <input
                    id="otp-code"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="123456"
                    className="w-full h-11 px-4 rounded-lg bg-[#0B0F17] border border-slate-700/80 text-center text-lg tracking-[0.35em] font-mono text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500 tabular-nums"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busy || otpCode.length < 6}
                  className="w-full h-11 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-sm font-medium text-white transition-colors cursor-pointer"
                >
                  {busy ? 'Verifying...' : 'Verify & Sign In'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setConfirmation(null);
                    setOtpCode('');
                    setStatusNote(null);
                    setError(null);
                  }}
                  className="w-full text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  Use a different phone number
                </button>
              </form>
            )}

            {statusNote && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
                {statusNote}
              </div>
            )}

            {error && (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
                {error}
              </div>
            )}

            <div id="chathux-recaptcha-container" />
          </div>

          <p className="text-center text-xs text-slate-500">
            ChathuX AI &middot; Owned by KG DINETH CHATHUMINA &middot; CYROX COMPANY
          </p>
        </div>
      </main>
    </div>
  );
}
