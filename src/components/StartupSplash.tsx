import { useEffect, useRef, useState } from 'react';

interface StartupSplashProps {
  onComplete: () => void;
}

type AudioState = 'idle' | 'playing' | 'blocked';

function scheduleTone(
  context: AudioContext,
  frequency: number,
  startAt: number,
  duration: number,
  volume: number,
  type: OscillatorType,
) {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, startAt);
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(volume, startAt + 0.04);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(startAt);
  oscillator.stop(startAt + duration + 0.05);
}

function playSoundSequence(context: AudioContext) {
  const startAt = context.currentTime + 0.05;
  const ambient = context.createOscillator();
  const ambientGain = context.createGain();
  ambient.type = 'sine';
  ambient.frequency.setValueAtTime(110, startAt);
  ambient.frequency.linearRampToValueAtTime(146.83, startAt + 4.8);
  ambientGain.gain.setValueAtTime(0.0001, startAt);
  ambientGain.gain.linearRampToValueAtTime(0.026, startAt + 1.1);
  ambientGain.gain.exponentialRampToValueAtTime(0.0001, startAt + 5.9);
  ambient.connect(ambientGain);
  ambientGain.connect(context.destination);
  ambient.start(startAt);
  ambient.stop(startAt + 5.95);

  scheduleTone(context, 220, startAt + 1.05, 0.72, 0.018, 'sine');
  scheduleTone(context, 740, startAt + 2.05, 0.34, 0.014, 'sine');
  scheduleTone(context, 1110, startAt + 2.16, 0.38, 0.009, 'sine');
  scheduleTone(context, 164.81, startAt + 3.48, 0.46, 0.03, 'triangle');
  scheduleTone(context, 659.25, startAt + 4.62, 0.72, 0.018, 'sine');
  scheduleTone(context, 783.99, startAt + 4.94, 0.9, 0.016, 'sine');
}

export default function StartupSplash({ onComplete }: StartupSplashProps) {
  const [leaving, setLeaving] = useState(false);
  const [muted, setMuted] = useState(() => {
    try {
      return window.localStorage.getItem('varni-splash-sound') === 'muted';
    } catch {
      return false;
    }
  });
  const [audioState, setAudioState] = useState<AudioState>('idle');
  const [logoState, setLogoState] = useState<'loading' | 'ready' | 'error'>('loading');
  const contextRef = useRef<AudioContext | null>(null);
  const soundStartedRef = useRef(false);
  const mutedRef = useRef(muted);

  useEffect(() => {
    mutedRef.current = muted;
    try {
      window.localStorage.setItem('varni-splash-sound', muted ? 'muted' : 'on');
    } catch {
      return undefined;
    }
    return undefined;
  }, [muted]);

  useEffect(() => {
    const startSound = async () => {
      if (mutedRef.current || soundStartedRef.current) return;

      try {
        const context = contextRef.current ?? new window.AudioContext();
        contextRef.current = context;
        await context.resume();
        if (context.state !== 'running') {
          setAudioState('blocked');
          return;
        }
        playSoundSequence(context);
        soundStartedRef.current = true;
        setAudioState('playing');
      } catch {
        setAudioState('blocked');
      }
    };

    const handleInteraction = () => {
      void startSound();
    };

    void startSound();
    window.addEventListener('pointerdown', handleInteraction);
    window.addEventListener('keydown', handleInteraction);

    return () => {
      window.removeEventListener('pointerdown', handleInteraction);
      window.removeEventListener('keydown', handleInteraction);
      const context = contextRef.current;
      if (context && context.state !== 'closed') void context.close();
    };
  }, []);

  useEffect(() => {
    const exitTimer = window.setTimeout(() => setLeaving(true), 5600);
    const completeTimer = window.setTimeout(onComplete, 6000);

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(completeTimer);
    };
  }, [onComplete]);

  const toggleSound = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    mutedRef.current = nextMuted;
    if (nextMuted) {
      const context = contextRef.current;
      if (context && context.state === 'running') void context.suspend();
      setAudioState('idle');
      return;
    }

    try {
      const context = contextRef.current ?? new window.AudioContext();
      contextRef.current = context;
      void context.resume().then(() => {
        if (context.state !== 'running' || soundStartedRef.current) return;
        playSoundSequence(context);
        soundStartedRef.current = true;
        setAudioState('playing');
      }).catch(() => setAudioState('blocked'));
    } catch {
      setAudioState('blocked');
    }
  };

  return (
    <div
      className={`cinematic-splash ${leaving ? 'cinematic-splash--leaving' : ''}`}
      role="status"
      aria-label="Loading Varni Insurance"
    >
      <div className="cinematic-splash__sweep" aria-hidden="true" />
      <div className="cinematic-splash__arc" aria-hidden="true" />
      <div className="cinematic-splash__content">
        <div className="cinematic-splash__mark" aria-hidden="true">
          {logoState !== 'error' && (
            <img
              src="/20230809_152739.png"
              alt=""
              className="cinematic-splash__logo cinematic-splash__logo--mark"
              onLoad={() => setLogoState('ready')}
              onError={() => setLogoState('error')}
            />
          )}
        </div>
        <div className="cinematic-splash__wordmark" aria-hidden="true">
          {logoState !== 'error' && <img src="/20230809_152739.png" alt="" className="cinematic-splash__logo cinematic-splash__logo--wordmark" />}
        </div>
        {logoState === 'error' && <p className="cinematic-splash__error">Varni Insurance</p>}
        <div className="cinematic-splash__rule" aria-hidden="true" />
        <p className="cinematic-splash__tagline">PROTECTING WHAT MATTERS</p>
      </div>
      <button
        type="button"
        className="cinematic-splash__sound"
        onClick={toggleSound}
        aria-label={muted ? 'Enable splash sound' : 'Mute splash sound'}
        aria-pressed={!muted}
      >
        <span className={`cinematic-splash__sound-bars ${muted ? 'is-muted' : ''}`} aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        <span>{muted ? 'Sound off' : audioState === 'blocked' ? 'Tap for sound' : 'Sound on'}</span>
      </button>
    </div>
  );
}
