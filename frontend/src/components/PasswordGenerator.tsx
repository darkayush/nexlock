import React, { useState, useEffect } from 'react';
import { Copy, Check, RotateCw, ShieldCheck } from 'lucide-react';
import { copySecret } from '../utils/clipboard.js';

interface PasswordGeneratorProps {
  onUsePassword?: (password: string) => void;
  inlineMode?: boolean;
}

export const PasswordGenerator: React.FC<PasswordGeneratorProps> = ({
  onUsePassword,
  inlineMode = false,
}) => {
  const [password, setPassword] = useState('');
  const [length, setLength] = useState(16);
  const [useUppercase, setUseUppercase] = useState(true);
  const [useLowercase, setUseLowercase] = useState(true);
  const [useNumbers, setUseNumbers] = useState(true);
  const [useSymbols, setUseSymbols] = useState(true);
  const [copied, setCopied] = useState(false);

  const generatePassword = () => {
    let charset = '';
    if (useUppercase) charset += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    if (useLowercase) charset += 'abcdefghijklmnopqrstuvwxyz';
    if (useNumbers) charset += '0123456789';
    if (useSymbols) charset += '!@#$%^&*()_+-=[]{}|;:,.<>?';

    if (!charset) {
      setPassword('');
      return;
    }

    // Rejection sampling: discard values from the incomplete top range so every
    // character is equally likely (plain modulo slightly favors early characters)
    const limit = Math.floor(0x100000000 / charset.length) * charset.length;
    const buffer = new Uint32Array(1);

    let result = '';
    while (result.length < length) {
      window.crypto.getRandomValues(buffer);
      if (buffer[0] < limit) {
        result += charset[buffer[0] % charset.length];
      }
    }
    setPassword(result);
  };

  useEffect(() => {
    generatePassword();
  }, [length, useUppercase, useLowercase, useNumbers, useSymbols]);

  const handleCopy = () => {
    if (!password) return;
    copySecret(password).catch(err => console.error('Copy failed:', err));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const getPasswordStrength = () => {
    if (password.length === 0) return { score: 0, label: 'None', color: 'bg-slate-700' };
    
    let entropy = 0;
    let poolSize = 0;
    if (useUppercase) poolSize += 26;
    if (useLowercase) poolSize += 26;
    if (useNumbers) poolSize += 10;
    if (useSymbols) poolSize += 26;

    if (poolSize > 0) {
      entropy = Math.round(password.length * Math.log2(poolSize));
    }

    if (entropy < 45) return { score: 1, label: 'Weak', color: 'bg-rose-500 text-rose-100', width: 'w-1/4' };
    if (entropy < 65) return { score: 2, label: 'Fair', color: 'bg-amber-500 text-amber-100', width: 'w-2/4' };
    if (entropy < 85) return { score: 3, label: 'Good', color: 'bg-brand-500 text-brand-100', width: 'w-3/4' };
    return { score: 4, label: 'Strong', color: 'bg-emerald-500 text-emerald-100', width: 'w-full' };
  };

  const strength = getPasswordStrength();

  return (
    <div className={`space-y-5 ${inlineMode ? '' : 'glass-card p-6 rounded-2xl max-w-sm w-full mx-auto'}`}>
      {!inlineMode && (
        <div className="flex items-center gap-2 border-b border-white/5 pb-3">
          <ShieldCheck className="w-5 h-5 text-brand-400" />
          <h4 className="font-bold text-slate-200">Password Generator</h4>
        </div>
      )}

      {/* Output screen */}
      <div className="bg-slate-950/60 border border-white/5 rounded-xl p-4 flex items-center justify-between gap-3">
        <span className="font-mono text-lg break-all select-all text-slate-100 pr-2">
          {password || <span className="text-slate-600">Select parameters...</span>}
        </span>
        <div className="flex gap-1.5 shrink-0">
          <button
            onClick={generatePassword}
            className="p-2 hover:bg-white/5 rounded-lg text-slate-400 hover:text-slate-200 transition-colors"
            title="Regenerate"
          >
            <RotateCw className="w-4 h-4" />
          </button>
          <button
            onClick={handleCopy}
            disabled={!password}
            className="p-2 hover:bg-white/5 rounded-lg text-slate-400 hover:text-slate-200 transition-colors"
            title="Copy Password"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Strength indicator */}
      {password && (
        <div className="space-y-1.5">
          <div className="flex justify-between text-[10px] font-bold text-slate-500 uppercase tracking-wider">
            <span>Strength</span>
            <span className="text-slate-300 font-semibold">{strength.label}</span>
          </div>
          <div className="h-1.5 w-full bg-slate-900 border border-white/5 rounded-full overflow-hidden">
            <div className={`h-full ${strength.color} ${strength.width} transition-all duration-300`}></div>
          </div>
        </div>
      )}

      {/* Sliders and choices */}
      <div className="space-y-4 pt-1">
        <div className="space-y-2">
          <div className="flex justify-between text-xs text-slate-400 font-semibold">
            <span>Length:</span>
            <span className="text-brand-400 font-bold">{length}</span>
          </div>
          <input
            type="range"
            min={8}
            max={64}
            value={length}
            onChange={(e) => setLength(parseInt(e.target.value))}
            className="w-full h-1 bg-slate-900 rounded-lg appearance-none cursor-pointer accent-brand-500"
          />
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs">
          <label className="flex items-center gap-2.5 cursor-pointer select-none text-slate-400 hover:text-slate-300">
            <input
              type="checkbox"
              checked={useUppercase}
              onChange={(e) => setUseUppercase(e.target.checked)}
              className="rounded bg-slate-950 border-white/5 text-brand-500 focus:ring-brand-500/50 w-4 h-4"
            />
            <span>Uppercase (A-Z)</span>
          </label>
          <label className="flex items-center gap-2.5 cursor-pointer select-none text-slate-400 hover:text-slate-300">
            <input
              type="checkbox"
              checked={useLowercase}
              onChange={(e) => setUseLowercase(e.target.checked)}
              className="rounded bg-slate-950 border-white/5 text-brand-500 focus:ring-brand-500/50 w-4 h-4"
            />
            <span>Lowercase (a-z)</span>
          </label>
          <label className="flex items-center gap-2.5 cursor-pointer select-none text-slate-400 hover:text-slate-300">
            <input
              type="checkbox"
              checked={useNumbers}
              onChange={(e) => setUseNumbers(e.target.checked)}
              className="rounded bg-slate-950 border-white/5 text-brand-500 focus:ring-brand-500/50 w-4 h-4"
            />
            <span>Numbers (0-9)</span>
          </label>
          <label className="flex items-center gap-2.5 cursor-pointer select-none text-slate-400 hover:text-slate-300">
            <input
              type="checkbox"
              checked={useSymbols}
              onChange={(e) => setUseSymbols(e.target.checked)}
              className="rounded bg-slate-950 border-white/5 text-brand-500 focus:ring-brand-500/50 w-4 h-4"
            />
            <span>Symbols (!@#)</span>
          </label>
        </div>
      </div>

      {onUsePassword && password && (
        <button
          onClick={() => onUsePassword(password)}
          className="w-full glass-button-primary py-2 text-xs font-semibold"
        >
          Insert Password
        </button>
      )}
    </div>
  );
};
