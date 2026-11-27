import {
  type AvatarMood,
  avatarAnimationPhase,
  avatarMoodIsBusy,
  type FaceId,
  type ResolvedVisor,
  resolveVisor,
  VISOR_EXPRESSIONS,
  VISOR_HOVER_FACES,
  type VisorAccessory,
  type VisorExpression,
  type VisorOptions,
  type VisorShape,
  visorParts,
  visorProfile,
} from "@openbot/brand/visor-avatar";
import type { AgentStepActivity, AvatarColor, AvatarHue } from "@openbot/contracts/ipc";
import { prefersReducedMotion } from "@openbot/ui/utils";
import { createEffect, createMemo, createSignal, createUniqueId, For, onSettled, Show, untrack } from "solid-js";
import { useAmbientMotion } from "../../ambient-motion";
import type { AgentProfile } from "../../data";
import { documentFocused } from "../../document-focus";
import { documentStillFaces } from "../../document-rendering";
import { observeOnScreen } from "../../on-screen";
import type { AvatarMotion } from "../../visor-avatar";

/** How a new face arrives: it pops in, or it is there at once. */
type FaceTransition = "pop" | "cut";

const WORKING_FACE_MIN_MS = 700;
const WORKING_FACE_MAX_MS = 3200;

const ACTIVITY_HOLD_MS = 1_400;

const BLINK_PERIOD_MS = 4_800;
const BLINK_MS = 192;

const PHOTO_BREATHE = "0.03";

/** The pointer moves the eyes by up to 3 units on each axis, and one unit moves them 0.6 in the picture. */
const LOOK_REACH = 3;
const LOOK_STEP = 0.6;

const STATIC_MOTIONS: ReadonlySet<AvatarMotion> = new Set(["hover", "idle"]);

const HOVER_GROUP = "[data-avatar-hover], button, a, [role='button'], [role='link'], [role='menuitem']";

interface AgentAvatarProps {
  agent?: Pick<AgentProfile, "avatarSeed" | "avatarHue" | "avatarColor" | "avatarUrl"> | undefined;
  seed?: string | undefined;
  hue?: AvatarHue | null;
  color?: AvatarColor | null | undefined;
  url?: string | null | undefined;
  motion?: AvatarMotion;
  mood?: AvatarMood;
  /** When the first blink comes, in seconds; by default the seed picks it. */
  animationOffset?: number;
  shape?: VisorShape;
  accessory?: VisorAccessory;
  expression?: VisorExpression;
  /** How a new face arrives: it grows into place, or it is simply there. */
  transition?: FaceTransition;
  followPointer?: boolean;
  workingFaces?: boolean;
  activity?: AgentStepActivity | null | undefined;
  eyeScale?: number;
  class?: string;
  style?: Record<string, string>;
}

export function AgentAvatar(props: AgentAvatarProps) {
  const seed = createMemo(() => props.seed ?? props.agent?.avatarSeed ?? "agent");
  const hue = createMemo(() => (props.hue !== undefined ? props.hue : (props.agent?.avatarHue ?? null)));
  const color = createMemo(() =>
    props.color !== undefined || props.hue !== undefined ? (props.color ?? null) : (props.agent?.avatarColor ?? null),
  );
  const motion = () => props.motion ?? "hover";
  const url = createMemo(() => (props.url !== undefined ? props.url : (props.agent?.avatarUrl ?? null)));
  const mood = (): AvatarMood => props.mood ?? "idle";
  const [imageFailed, setImageFailed] = createSignal(false);
  createEffect(
    () => url(),
    () => {
      setImageFailed(false);
    },
  );
  const className = () => `agent-avatar agent-avatar-motion-${motion()} ${props.class ?? ""}`;
  const ambientMotion = useAmbientMotion();
  const breathe = () => (avatarMoodIsBusy(mood()) && ambientMotion() ? PHOTO_BREATHE : undefined);
  const photoStyle = (): Record<string, string> => {
    const amount = breathe();
    return amount ? { ...props.style, "--agent-avatar-breathe": amount } : { ...props.style };
  };
  return (
    <Show
      when={url() && !imageFailed()}
      fallback={
        <GeneratedAvatar
          seed={seed()}
          hue={hue()}
          color={color()}
          motion={motion()}
          mood={mood()}
          animationOffset={props.animationOffset}
          shape={props.shape}
          accessory={props.accessory}
          expression={props.expression}
          transition={props.transition ?? "pop"}
          followPointer={props.followPointer === true}
          workingFaces={props.workingFaces === true}
          activity={props.activity ?? null}
          eyeScale={props.eyeScale}
          class={className()}
          style={props.style}
        />
      }
    >
      <span
        class={`${className()} agent-avatar-custom`}
        style={photoStyle()}
        data-avatar="image"
        data-mood={mood()}
        data-breathe={breathe()}
        aria-hidden="true"
      >
        <AvatarImage url={url()} onFailed={() => setImageFailed(true)} />
      </span>
    </Show>
  );
}

function AvatarImage(props: { url: string | null; onFailed: () => void }) {
  return <img src={props.url ?? ""} alt="" draggable={false} onError={() => props.onFailed()} />;
}

function GeneratedAvatar(props: {
  seed: string;
  hue: AvatarHue | null;
  color: AvatarColor | null;
  motion: AvatarMotion;
  mood: AvatarMood;
  animationOffset?: number | undefined;
  shape?: VisorShape | undefined;
  accessory?: VisorAccessory | undefined;
  expression?: VisorExpression | undefined;
  transition: FaceTransition;
  followPointer: boolean;
  workingFaces: boolean;
  activity: AgentStepActivity | null;
  eyeScale?: number | undefined;
  class: string;
  style?: Record<string, string> | undefined;
}) {
  let element: HTMLSpanElement | undefined;
  const clipId = `visor-${createUniqueId()}`;
  const [interacting, setInteracting] = createSignal(false);
  const [prefersReduced, setPrefersReduced] = createSignal(prefersReducedMotion());
  const [onScreen, setOnScreen] = createSignal(true);
  const [blinking, setBlinking] = createSignal(false);
  const [pointerLook, setPointerLook] = createSignal<[number, number] | null>(null);
  const reducedMotion = () => prefersReduced() || documentStillFaces();
  const ambientMotion = useAmbientMotion();
  const cyclesFaces = () => props.workingFaces && props.mood === "working";
  const [workingFace, setWorkingFace] = createSignal<VisorExpression>(nextWorkingFace(null));
  const requestedActivity = () =>
    props.mood === "working" && !props.workingFaces && !reducedMotion() ? props.activity : null;
  const shownActivity = createHeldActivity(requestedActivity, ACTIVITY_HOLD_MS);
  const restingExpression = createMemo(
    () => props.expression ?? visorProfile(props.seed, props.hue, props.color).expression,
  );
  const hovered = () =>
    interacting() &&
    !reducedMotion() &&
    props.mood === "idle" &&
    props.shape === undefined &&
    props.expression === undefined;
  const [hoverFace, setHoverFace] = createSignal<FaceId | null>(null);
  // A face that replaces the mood's own, which keeps what the mood adds: the scan line, the badge or the "z".
  const forcedFace = (): FaceId | undefined => {
    if (cyclesFaces()) return reducedMotion() ? "attentif" : workingFace();
    return (hovered() ? hoverFace() : null) ?? props.expression;
  };
  const asked = (size: number): VisorOptions => ({
    seed: props.seed,
    hue: props.hue,
    color: props.color,
    size,
    mood: props.mood,
    activity: shownActivity(),
    face: forcedFace(),
    shape: props.shape,
    accessory: props.accessory,
    eyeScale: props.eyeScale,
  });
  // Both layer sets are drawn, and the stylesheet shows the one that fits the avatar's box.
  const regular = createMemo(() => resolveVisor(asked(64)));
  const small = createMemo(() => resolveVisor(asked(16)));
  const clips = createMemo(() => visorParts(regular(), clipId));

  const animated = () =>
    (props.followPointer && documentFocused()) ||
    (avatarMoodIsBusy(props.mood) && ambientMotion()) ||
    (!STATIC_MOTIONS.has(props.motion) && documentFocused()) ||
    interacting();
  /** Whether anything may move now: never off screen, and never for a reader who asked for less motion. */
  const running = () => onScreen() && !reducedMotion() && animated();
  const breathe = () =>
    avatarMoodIsBusy(props.mood) && ambientMotion() && !reducedMotion() ? PHOTO_BREATHE : undefined;
  const spanStyle = () => {
    const amount = breathe();
    return amount ? { ...props.style, "--agent-avatar-breathe": amount } : props.style;
  };

  createEffect(
    () => cyclesFaces() && !reducedMotion() && ambientMotion() && onScreen(),
    (cycling) => {
      if (!cycling) return;
      let timer = 0;
      const schedule = () => {
        timer = window.setTimeout(
          () => {
            setWorkingFace((current) => nextWorkingFace(current));
            schedule();
          },
          WORKING_FACE_MIN_MS + Math.random() * (WORKING_FACE_MAX_MS - WORKING_FACE_MIN_MS),
        );
      };
      schedule();
      return () => window.clearTimeout(timer);
    },
  );

  createEffect(running, (moves) => {
    if (!moves) return;
    let open: number | undefined;
    let next: number | undefined;
    const blink = (wait: number) => {
      next = window.setTimeout(() => {
        setBlinking(true);
        open = window.setTimeout(() => setBlinking(false), BLINK_MS);
        blink(BLINK_PERIOD_MS);
      }, wait);
    };
    blink(untrack(() => props.animationOffset ?? avatarAnimationPhase(props.seed)) * 1000);
    return () => {
      window.clearTimeout(next);
      window.clearTimeout(open);
      setBlinking(false);
    };
  });

  createEffect(
    () => props.followPointer && running(),
    (follows) => {
      if (!follows) return;
      const look = (event: PointerEvent) => {
        if (event.pointerType && event.pointerType !== "mouse") return;
        const box = element?.getBoundingClientRect();
        if (box) setPointerLook(lookToward(box, event.clientX, event.clientY));
      };
      const rest = () => setPointerLook(null);
      window.addEventListener("pointermove", look);
      document.documentElement.addEventListener("pointerleave", rest);
      return () => {
        window.removeEventListener("pointermove", look);
        document.documentElement.removeEventListener("pointerleave", rest);
        rest();
      };
    },
  );

  // A face grows into place only when it replaces another one on an avatar that moves.
  let mounted = false;
  const entersWithPop = () => mounted && props.transition === "pop" && running();

  onSettled(() => {
    mounted = true;
    const media = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const syncReducedMotion = () => setPrefersReduced(media?.matches ?? false);
    syncReducedMotion();
    media?.addEventListener?.("change", syncReducedMotion);
    const stopObservingVisibility = element ? observeOnScreen(element, setOnScreen) : undefined;

    const group = element?.closest<HTMLElement>(`${HOVER_GROUP}, [tabindex]`);
    const interactionTarget = group?.matches(HOVER_GROUP) ? group : element;
    const startInteraction = () => {
      if (!interacting()) setHoverFace((previous) => randomHoverFace(previous, restingExpression()));
      setInteracting(true);
    };
    const stopInteraction = () => setInteracting(false);
    const startFocusInteraction = (event: FocusEvent) => {
      if (event.target instanceof Element && event.target.matches(":focus-visible")) startInteraction();
    };
    const stopFocusInteraction = (event: FocusEvent) => {
      if (!(event.relatedTarget instanceof Node) || !interactionTarget?.contains(event.relatedTarget)) {
        stopInteraction();
      }
    };
    interactionTarget?.addEventListener("pointerenter", startInteraction);
    interactionTarget?.addEventListener("pointerleave", stopInteraction);
    interactionTarget?.addEventListener("focusin", startFocusInteraction);
    interactionTarget?.addEventListener("focusout", stopFocusInteraction);

    return () => {
      stopObservingVisibility?.();
      media?.removeEventListener?.("change", syncReducedMotion);
      interactionTarget?.removeEventListener("pointerenter", startInteraction);
      interactionTarget?.removeEventListener("pointerleave", stopInteraction);
      interactionTarget?.removeEventListener("focusin", startFocusInteraction);
      interactionTarget?.removeEventListener("focusout", stopFocusInteraction);
    };
  });

  return (
    <span
      ref={element}
      class={`${props.class} agent-avatar-visor`}
      style={spanStyle()}
      data-avatar="generated"
      data-mood={props.mood}
      data-breathe={breathe()}
      data-animated={running() ? "" : undefined}
      data-still={reducedMotion() ? "" : undefined}
      data-blink={blinking() ? "" : undefined}
      aria-hidden="true"
    >
      <svg class="visor-avatar-svg" viewBox="0 0 100 100" width="100%" height="100%" aria-hidden="true">
        <defs>
          <clipPath id={`${clipId}-head`} innerHTML={clips().head} />
          <clipPath id={`${clipId}-screen`} innerHTML={clips().screenClip} />
        </defs>
        <g class="visor-regular">
          <VisorLayers visor={regular()} id={clipId} look={pointerLook()} entersWithPop={entersWithPop} />
        </g>
        <g class="visor-small">
          <VisorLayers visor={small()} id={clipId} look={pointerLook()} entersWithPop={entersWithPop} />
        </g>
      </svg>
    </span>
  );
}

/**
 * One layer set. The shapes come from the shared drawing as SVG text made of its constants and a checked colour. The
 * groups are the component's, so a new face replaces only the face and the scan line keeps sweeping.
 */
function VisorLayers(props: {
  visor: ResolvedVisor;
  id: string;
  look: [number, number] | null;
  entersWithPop: () => boolean;
}) {
  // The eyes are drawn looking straight ahead and then moved, so that a new look glides there.
  const parts = createMemo(() => visorParts({ ...props.visor, look: [0, 0] }, props.id));
  const face = createMemo(() => {
    const current = parts();
    return JSON.stringify([current.eyes, current.dots, current.cheeksAndMouth]);
  });
  const translate = () => {
    const [x, y] = props.look ?? props.visor.look;
    return `${x * LOOK_STEP}px ${y * LOOK_STEP}px`;
  };
  return (
    <>
      <g innerHTML={parts().accessory} />
      <g class="visor-head" fill={props.visor.profile.head} innerHTML={parts().head} />
      <g innerHTML={parts().volume} />
      <g innerHTML={parts().screen} />
      <Show when={parts().scan !== ""}>
        <g clip-path={`url(#${props.id}-screen)`}>
          <g class="visor-scan-track" innerHTML={parts().scan} />
        </g>
      </Show>
      <Show when={face()} keyed>
        {(_) => {
          const current = untrack(parts);
          return (
            <g class="visor-face" data-enter={untrack(props.entersWithPop) ? "pop" : undefined}>
              <g class="visor-eyes" style={{ translate: translate() }}>
                <For each={current.eyes ?? []}>
                  {(eye) => <g class="visor-eye" data-blinks={eye.blinks ? "" : undefined} innerHTML={eye.shapes} />}
                </For>
                <g innerHTML={current.dots} />
              </g>
              <g innerHTML={current.cheeksAndMouth} />
            </g>
          );
        }}
      </Show>
      <g innerHTML={parts().marks} />
    </>
  );
}

/** Where the eyes look for a pointer there: toward it, as far as the pointer is toward the window's edge. */
function lookToward(box: DOMRect, pointerX: number, pointerY: number): [number, number] {
  const centerX = box.left + box.width / 2;
  const centerY = box.top + box.height / 2;
  let x = (pointerX - centerX) / Math.max(centerX, window.innerWidth - centerX, 1);
  let y = (pointerY - centerY) / Math.max(centerY, window.innerHeight - centerY, 1);
  // The direction is held inside the unit circle, as the logo's is.
  const distance = Math.hypot(x, y);
  if (distance > 1) {
    x /= distance;
    y /= distance;
  }
  return [x * LOOK_REACH, y * LOOK_REACH];
}

function randomHoverFace(previous: FaceId | null, resting: VisorExpression): FaceId {
  const choices = VISOR_HOVER_FACES.filter((face) => face !== previous && face !== resting);
  return choices[Math.floor(Math.random() * choices.length)] ?? "wink";
}

function nextWorkingFace(current: VisorExpression | null): VisorExpression {
  const choices = VISOR_EXPRESSIONS.filter((face) => face !== current);
  return choices[Math.floor(Math.random() * choices.length)] ?? "attentif";
}

function createHeldActivity(value: () => AgentStepActivity | null, holdMs: number): () => AgentStepActivity | null {
  const [shown, setShown] = createSignal<AgentStepActivity | null>(null);
  let shownAt = 0;
  createEffect(value, (next) => {
    const wait = shownAt + holdMs - Date.now();
    const show = () => {
      shownAt = Date.now();
      setShown(next);
    };
    if (wait <= 0) {
      show();
      return;
    }
    const timer = window.setTimeout(show, wait);
    return () => window.clearTimeout(timer);
  });
  return shown;
}
