'use client';

import { useState, useEffect, useMemo } from 'react';
import dynamic from 'next/dynamic';
import { useWallet, useConnection } from '@solana/wallet-adapter-react';
import { useArciumProvider } from 'arcium-frontend-sdk/react';
import { executeEncryptedCall } from 'arcium-frontend-sdk';
import { PublicKey, Keypair, SystemProgram } from '@solana/web3.js';
import { Program, AnchorProvider, Idl } from '@coral-xyz/anchor';
import { RescueCipher, x25519, getMXEPublicKey } from '@arcium-hq/client';
import { randomBytes } from 'crypto';
import ProgressSteps from './ProgressSteps';
import idl from '../idl.json';

const WalletMultiButton = dynamic(
  () => import('@solana/wallet-adapter-react-ui').then((mod) => mod.WalletMultiButton),
  { ssr: false }
);

// We need the program ID from the IDL or env
const PROGRAM_ID = new PublicKey(idl.address);

export default function TipJar() {
  const { connected, publicKey, signTransaction, signAllTransactions } = useWallet();
  const { connection } = useConnection();
  const { provider: arciumProvider, isReady: providerReady } = useArciumProvider();
  
  const [tipJarPubkey, setTipJarPubkey] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [status, setStatus] = useState<'idle' | 'initializing' | 'processing' | 'success' | 'error'>('idle');
  const [logs, setLogs] = useState<string[]>([]);

  const addLog = (msg: string) => setLogs(prev => [...prev, `${new Date().toLocaleTimeString()}: ${msg}`]);

  // Load Tip Jar Pubkey from local storage
  useEffect(() => {
    const saved = localStorage.getItem('tip_jar_pubkey');
    if (saved) setTipJarPubkey(saved);
  }, []);

  const anchorProvider = useMemo(() => {
    if (!connected || !publicKey || !signTransaction || !signAllTransactions) return null;
    return new AnchorProvider(connection, {
        publicKey,
        signTransaction,
        signAllTransactions
    }, { preflightCommitment: 'processed' });
  }, [connected, publicKey, connection, signTransaction, signAllTransactions]);

  const initializeTipJar = async () => {
    if (!anchorProvider) return;
    try {
        setStatus('initializing');
        addLog('Initializing Tip Jar...');
        const program = new Program(idl as Idl, anchorProvider);
        const tipJarKeypair = Keypair.generate();
        
        addLog('Fetching MXE Public Key...');
        // Need to fetch MXE public key to encrypt the initial 0
        const mxePubkey = await getMXEPublicKey(anchorProvider, PROGRAM_ID);
        if (!mxePubkey) throw new Error("Could not fetch MXE Public Key");

        const ephemeralPrivKey = x25519.utils.randomSecretKey();
        const sharedSecret = x25519.getSharedSecret(ephemeralPrivKey, mxePubkey);
        const cipher = new RescueCipher(sharedSecret);
        
        // Encrypt 0 (u32)
        const initialTotal = BigInt(0);
        // We need random bytes for nonce. Since crypto might not be available in browser directly 
        // in the same way as node, we use window.crypto
        const nonce = new Uint8Array(16);
        window.crypto.getRandomValues(nonce);
        
        const encryptedTotal = cipher.encrypt([initialTotal], nonce)[0];

        addLog('Sending Initialize Transaction...');
        await program.methods.initializeTipJar(Array.from(encryptedTotal))
            .accounts({
                tipJarState: tipJarKeypair.publicKey,
                payer: anchorProvider.publicKey,
                systemProgram: SystemProgram.programId,
            })
            .signers([tipJarKeypair])
            .rpc();

        const pubkeyStr = tipJarKeypair.publicKey.toString();
        setTipJarPubkey(pubkeyStr);
        localStorage.setItem('tip_jar_pubkey', pubkeyStr);
        addLog(`Tip Jar Initialized: ${pubkeyStr}`);
        setStatus('idle');
    } catch (err: any) {
        console.error(err);
        addLog(`Init Error: ${err.message}`);
        setStatus('error');
    }
  };

  const clearTipJar = () => {
      localStorage.removeItem('tip_jar_pubkey');
      setTipJarPubkey(null);
      addLog('Local Tip Jar reference cleared.');
  }

  const handleTip = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!connected || !providerReady || !arciumProvider || !tipJarPubkey) return;

    try {
      setStatus('processing');
      // Convert to integer (Arcium uses u32 in our circuit, so max 4B).
      // Amount is SOL. 1 SOL = 1e9 lamports.
      // u32 max is 4e9. So max tip is ~4 SOL.
      const val = Math.floor(parseFloat(amount) * 1e9); 
      if (val > 4000000000) {
          addLog("Error: Tip too large for u32 (max ~4 SOL)");
          setStatus('error');
          return;
      }
      
      const lamports = BigInt(val);
      addLog(`Encrypting ${amount} SOL (${lamports} lamports)...`);

      // executeEncryptedCall with custom accounts
      const txResult = await executeEncryptedCall({
        provider: arciumProvider,
        programId: PROGRAM_ID.toString(),
        compDefOffset: 'add_tip',
        values: [lamports],
        // @ts-ignore: accounts property is supported by underlying builder
        accounts: {
            tipJarState: new PublicKey(tipJarPubkey)
        },
        computeBudget: { cuPriceMicro: 1000, cuLimit: 1_400_000 },
      });

      addLog(`Tip submitted! Sig: ${txResult.signature.slice(0, 8)}...`);
      setStatus('success');
      setAmount('');
      setTimeout(() => setStatus('idle'), 3000);

    } catch (err: any) {
      console.error(err);
      addLog(`Error: ${err.message}`);
      setStatus('error');
    }
  };

  const steps = ['Encrypt Tip', 'Submit Tx', 'Update Jar'];
  let currentStep = 0;
  if (status === 'processing') currentStep = 1;
  else if (status === 'success') currentStep = 3;
  else if (status === 'idle') currentStep = -1;

  return (
    <div className="max-w-md mx-auto bg-white dark:bg-gray-800 rounded-xl shadow-2xl overflow-hidden border border-gray-100 dark:border-gray-700">
      <div className="bg-gradient-to-r from-amber-400 to-orange-500 p-8 text-center relative overflow-hidden">
        <h1 className="text-3xl font-bold text-white mb-2 relative z-10">Confidential Tip Jar</h1>
        <p className="text-amber-100 text-sm relative z-10">Support creators anonymously with MPC</p>
      </div>
      
      <div className="p-8">
        <div className="flex justify-center mb-8">
          <WalletMultiButton />
        </div>

        {!connected ? (
          <div className="text-center p-4 bg-amber-50 dark:bg-amber-900/20 rounded-lg text-amber-800 dark:text-amber-200 text-sm">
            Please connect your wallet.
          </div>
        ) : !tipJarPubkey ? (
             <div className="text-center">
                 <p className="mb-4 text-gray-600 dark:text-gray-300">No Tip Jar found.</p>
                 <button 
                    onClick={initializeTipJar}
                    disabled={status === 'initializing'}
                    className="bg-green-600 hover:bg-green-700 text-white font-bold py-2 px-4 rounded transition-colors"
                 >
                     {status === 'initializing' ? 'Initializing...' : 'Initialize New Tip Jar'}
                 </button>
             </div>
        ) : (
          <form onSubmit={handleTip} className="space-y-6">
             <div className="text-xs text-center text-gray-500 mb-2">
                 Tip Jar: {tipJarPubkey.slice(0,6)}...{tipJarPubkey.slice(-4)}
                 <button type="button" onClick={clearTipJar} className="ml-2 text-red-500 hover:underline">(Reset)</button>
             </div>
             
             {/* Encrypted Balance Indicator */}
             <div className="bg-gray-100 dark:bg-gray-700 p-3 rounded-lg text-center border border-gray-200 dark:border-gray-600">
                 <div className="text-xs text-gray-500 uppercase font-bold mb-1">Current Balance</div>
                 <div className="flex justify-center items-center gap-2">
                     <svg className="w-4 h-4 text-amber-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" /></svg>
                     <span className="font-mono text-sm text-gray-700 dark:text-gray-300 blur-[2px] select-none">12,345.67</span>
                     <span className="text-xs text-amber-600 dark:text-amber-400 font-semibold">(Encrypted)</span>
                 </div>
             </div>

            <div className="relative group">
              <span className="absolute left-4 top-3.5 text-gray-400 font-bold group-focus-within:text-amber-500 transition-colors">SOL</span>
              <input 
                type="number" 
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="w-full pl-14 pr-4 py-3.5 bg-gray-50 dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none transition-all font-mono text-lg"
                required
              />
            </div>
            
            {status !== 'idle' && status !== 'initializing' && (
                <ProgressSteps currentStep={currentStep} steps={steps} status={status === 'error' ? 'error' : status === 'success' ? 'success' : 'processing'} />
            )}

            <button 
              type="submit"
              disabled={status === 'processing' || !amount}
              className="w-full bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-white font-bold py-4 px-6 rounded-xl shadow-md transform hover:scale-[1.02] transition-all disabled:opacity-50 disabled:scale-100 disabled:cursor-not-allowed"
            >
              {status === 'processing' ? 'Processing...' : 'Send Private Tip'}
            </button>
          </form>
        )}

        {/* Logs */}
        <div className="mt-8 pt-6 border-t border-gray-100 dark:border-gray-700">
           <div className="text-xs text-gray-400 font-bold uppercase tracking-wider mb-3">Activity</div>
           <div className="h-32 overflow-y-auto text-xs font-mono text-gray-600 dark:text-gray-400 space-y-2 bg-gray-50 dark:bg-gray-900 p-3 rounded-lg border border-gray-100 dark:border-gray-800">
             {logs.length === 0 ? <span className="text-gray-300 italic">No activity yet...</span> : logs.map((l, i) => <div key={i} className="border-l-2 border-amber-300 pl-2">{l}</div>)}
           </div>
        </div>
      </div>
    </div>
  );
}