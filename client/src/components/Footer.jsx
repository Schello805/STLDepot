import React, { useState } from 'react';
import { ShieldCheck, ArrowUpCircle, CheckCircle2, RefreshCw } from 'lucide-react';
import { useDialog } from '../context/DialogContext';

function GitHubIcon({ className = "w-4 h-4" }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
    </svg>
  );
}

export default function Footer({ systemInfo }) {
  const { confirm, alert } = useDialog();
  const [localUpdateInfo, setLocalUpdateInfo] = useState(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [updateStatusText, setUpdateStatusText] = useState('');

  const authorName = systemInfo?.author || 'Michael Schellenberger';
  const githubUrl = systemInfo?.github_repo || 'https://github.com/Schello805/STLDepot';
  const version = systemInfo?.version || '1.0.0';
  const revision = systemInfo?.revision || 'rev-2026.09';
  const updateInfo = localUpdateInfo || systemInfo?.update_info;

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    try {
      const res = await fetch('/api/system/check-update');
      const data = await res.json();
      if (data.success && data.update_info) {
        setLocalUpdateInfo(data.update_info);
      }
    } catch {
      // ignore network error
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleAutoUpdate = async () => {
    const ok = await confirm({
      title: 'Automatisches Update starten?',
      message: `Neue Version verfügbar (${updateInfo?.remoteRevision || 'neu'}${updateInfo?.commitMessage ? `: "${updateInfo.commitMessage}"` : ''}).\n\nSTLDepot zieht den neuesten Stand von GitHub, baut das Frontend neu und startet den Dienst automatisch neu.`,
      confirmText: 'Jetzt updaten',
      cancelText: 'Abbrechen',
      type: 'info'
    });
    if (!ok) return;

    setUpdating(true);
    setUpdateStatusText('Update läuft… Code wird geladen & gebaut');
    const previousRevision = revision;

    try {
      const res = await fetch('/api/system/update', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setUpdating(false);
        setUpdateStatusText('');
        await alert({
          title: 'Update nicht möglich',
          message: data.error || 'Automatisches Update konnte nicht gestartet werden.',
          type: 'warning'
        });
        return;
      }

      // Poll until server restarts with new revision or finishes update
      let attempts = 0;
      const poll = async () => {
        attempts += 1;
        if (attempts > 90) {
          setUpdating(false);
          setUpdateStatusText('');
          window.location.reload();
          return;
        }
        try {
          const infoRes = await fetch('/api/system/info', { cache: 'no-store' });
          if (infoRes.ok) {
            const infoData = await infoRes.json();
            if (infoData.revision && infoData.revision !== previousRevision) {
              setUpdateStatusText('Update fertig! Lade neu…');
              setTimeout(() => window.location.reload(), 800);
              return;
            }
          }
          const stRes = await fetch('/api/system/update-status', { cache: 'no-store' });
          if (stRes.ok) {
            const st = await stRes.json();
            if (!st.running && st.finishedAt) {
              if (st.exitCode === 0) {
                setUpdateStatusText('Update fertig! Lade neu…');
                setTimeout(() => window.location.reload(), 1000);
                return;
              } else {
                setUpdating(false);
                setUpdateStatusText('');
                await alert({
                  title: 'Update fehlgeschlagen',
                  message: st.log ? st.log.slice(-600) : 'Bitte update.log auf dem Server prüfen.',
                  type: 'error'
                });
                return;
              }
            }
          }
        } catch {
          setUpdateStatusText('Server startet neu…');
        }
        setTimeout(poll, 2500);
      };
      setTimeout(poll, 4000);
    } catch (err) {
      setUpdating(false);
      setUpdateStatusText('');
      await alert({
        title: 'Fehler beim Update',
        message: err.message || 'Verbindung zum Server fehlgeschlagen.',
        type: 'error'
      });
    }
  };

  return (
    <footer className="mt-10 sm:mt-20 border-t border-slate-800/80 bg-slate-900/60 backdrop-blur-md text-slate-400 pt-6 pb-28 sm:py-10 transition-colors">
      <div className="w-[92%] max-w-[2400px] mx-auto px-2 sm:px-4 lg:px-6">
        <div className="flex flex-col md:flex-row items-center justify-between gap-6">
          
          {/* Project & Creator Info */}
          <div className="flex flex-col sm:flex-row items-center gap-3 text-center sm:text-left">
            <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 shadow-inner overflow-hidden p-0.5">
              <img src="/logo.png" alt="STLDepot Logo" className="w-full h-full object-contain" />
            </div>
            <div>
              <div className="flex items-center gap-2 justify-center sm:justify-start">
                <span className="text-sm font-semibold text-slate-200">
                  STL-Storage Hub
                </span>
                <span className="px-2 py-0.5 text-[10px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-full flex items-center gap-1">
                  <ShieldCheck className="w-3 h-3" /> CC BY-NC 4.0
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Open Source Projekt von <span className="text-slate-200 font-medium">{authorName}</span>
              </p>
            </div>
          </div>

          {/* Dynamic Revision / Version & 1-Click Auto-Update */}
          <div className="flex flex-col sm:flex-row items-center gap-2.5 flex-wrap justify-center">
            <div className="flex items-center gap-2.5 px-4 py-2 rounded-2xl bg-slate-900/90 border border-slate-800 text-xs text-slate-300 font-mono shadow-sm">
              <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping"></span>
              <span>Version: <strong className="text-white">v{version}</strong></span>
              <span className="text-slate-600">|</span>
              <span className="text-cyan-400 font-semibold" title="Dynamische Git-Revisionsnummer">Rev. {revision}</span>
            </div>

            {updating ? (
              <div className="flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-cyan-500/20 border border-cyan-500/50 text-cyan-200 text-xs font-semibold shadow-lg">
                <RefreshCw className="w-4 h-4 text-cyan-400 animate-spin shrink-0" />
                <span>{updateStatusText || 'Update läuft…'}</span>
              </div>
            ) : updateInfo?.updateAvailable ? (
              <button
                type="button"
                onClick={handleAutoUpdate}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-amber-500/20 border border-amber-500/50 text-amber-300 hover:bg-amber-500/30 text-xs font-semibold shadow-lg shadow-amber-500/10 transition animate-pulse cursor-pointer"
                title={`Klicken für automatisches Update auf ${updateInfo.remoteRevision}${updateInfo.commitMessage ? ` (${updateInfo.commitMessage})` : ''}`}
              >
                <ArrowUpCircle className="w-4 h-4 text-amber-400 shrink-0" />
                <span>Jetzt updaten ({updateInfo.remoteRevision})</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleCheckUpdate}
                disabled={checkingUpdate}
                className="flex items-center gap-1.5 px-3 py-2 rounded-2xl bg-slate-900/70 hover:bg-slate-800 border border-slate-800/80 text-[11px] text-emerald-400 font-medium shadow-sm transition cursor-pointer disabled:opacity-60"
                title="Klicken, um sofort auf GitHub nach neuen Updates zu suchen"
              >
                {checkingUpdate ? (
                  <RefreshCw className="w-3.5 h-3.5 text-cyan-400 animate-spin shrink-0" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                )}
                <span>{checkingUpdate ? 'Prüfe…' : 'Aktuell · Update prüfen'}</span>
              </button>
            )}
          </div>

          {/* GitHub & Mac App Links */}
          <div className="flex flex-wrap items-center justify-center gap-3">
            <a
              href="https://github.com/Schello805/aiprintstudio"
              target="_blank"
              rel="noopener noreferrer"
              title="AIPrintStudio: Aus 2D-Bildern (Wappen, Logos) 3D-Druckdateien erstellen (auch mehrfarbig)!"
              className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-slate-900 to-slate-800 hover:from-slate-800 hover:to-slate-700 text-slate-100 text-xs font-semibold border border-cyan-500/30 hover:border-cyan-400 shadow-md transition group"
            >
              <span className="text-base">🍎</span>
              <div className="text-left">
                <span className="block leading-tight">Mac App: <strong className="text-cyan-400 group-hover:text-cyan-300">AIPrintStudio</strong></span>
                <span className="block text-[10px] text-slate-400 font-normal">Bilder & Logos zu 3D-Druck (auch mehrfarbig)</span>
              </div>
            </a>

            <a
              href={githubUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-2.5 px-4 py-2.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-100 text-xs font-semibold border border-slate-700 hover:border-cyan-500/50 shadow-md hover:shadow-cyan-500/10 transition group"
            >
              <GitHubIcon className="w-4 h-4 text-slate-300 group-hover:text-cyan-400 transition-colors" />
              <span>GitHub Repository</span>
            </a>
          </div>

        </div>

        {/* Sub-footer Copyright & Disclaimer */}
        <div className="mt-8 pt-6 border-t border-slate-800/50 flex flex-col sm:flex-row items-center justify-between text-[11px] text-slate-500 gap-2 text-center sm:text-left">
          <p>
            Freie Nutzung für private Maker & 3D-Druck Enthusiasten. Nicht kommerziell lizenziert (CC BY-NC 4.0).
          </p>
          <p className="flex items-center gap-1">
            Entwickelt mit Three.js, React & Express
          </p>
        </div>
      </div>
    </footer>
  );
}
