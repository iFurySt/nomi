import { useLanguage } from "../i18n/language";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Pause, Play } from "../components/icons";
import { Tooltip } from "../components/Tooltip";

/** Playback is view-local. Every advance invokes the same validated action as a click. */
export function InteractiveStepper({
  position,
  previousAction,
  nextAction,
  atStart,
  disabled,
  checkpoint,
  delay,
  nextLabel,
  onAction,
  restartControl,
}: {
  position: number;
  previousAction: string;
  nextAction: string;
  atStart: boolean;
  disabled: boolean;
  checkpoint: boolean;
  delay: number;
  nextLabel: string;
  onAction: (id: string) => void;
  restartControl?: ReactNode;
}) {
  const { t } = useLanguage();
  const [auto, setAuto] = useState(false);
  const [playing, setPlaying] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const action = useRef(onAction);
  action.current = onAction;
  useEffect(() => {
    if (!playing) return;
    if (disabled || checkpoint || position === 0) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => action.current(nextAction), delay);
    return () => clearTimeout(timer);
  }, [playing, position, disabled, checkpoint, delay, nextAction]);
  useEffect(() => {
    const stop = () => setPlaying(false);
    const observer = new IntersectionObserver((entries) => {
      if (!entries[0].isIntersecting) stop();
    });
    observer.observe(root.current!);
    document.addEventListener("visibilitychange", stop);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", stop);
    };
  }, []);
  return (
    <div className="lesson-stepper" ref={root}>
      <div className="lesson-mode" role="group" aria-label={t("Playback mode")}>
        <button
          aria-pressed={auto}
          onClick={() => {
            setPlaying(false);
            setAuto(true);
          }}
        >
          {t("Automatic")}
        </button>
        <button
          aria-pressed={!auto}
          onClick={() => {
            setPlaying(false);
            setAuto(false);
          }}
        >
          {t("Manual")}
        </button>
      </div>
      <div className="lesson-navigation">
        {restartControl}
        <Tooltip label={t("Previous step")}>
          <button
            aria-label={t("Previous step")}
            disabled={atStart}
            onClick={() => {
              setPlaying(false);
              onAction(previousAction);
            }}
          >
            <ArrowLeft size={16} />
          </button>
        </Tooltip>
        <Tooltip label={playing ? t("Pause") : nextLabel}>
          <button
            aria-label={playing ? t("Pause") : nextLabel}
            disabled={disabled}
            onClick={() => {
              if (playing) {
                setPlaying(false);
                return;
              }
              onAction(nextAction);
              if (auto) setPlaying(true);
            }}
          >
            {playing ? (
              <Pause size={16} />
            ) : auto ? (
              <Play size={16} />
            ) : (
              <ArrowRight size={16} />
            )}
          </button>
        </Tooltip>
      </div>
    </div>
  );
}
