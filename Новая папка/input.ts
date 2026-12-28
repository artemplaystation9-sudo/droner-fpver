import {useEffect, useRef, type MutableRefObject, type RefObject} from 'react';

/** Actions that can be triggered by the user. */
export type InputAction =
  | 'left'
  | 'right'
  | 'up'
  | 'down'
  | 'yawLeft'
  | 'yawRight'
  | 'tiltUp'
  | 'tiltDown'
  | 'throttleUp'
  | 'throttleDown'
  | 'confirm'
  | 'cancel'
  | 'tap'
  | 'boost'
  | 'land'
  | 'landAmbushA'
  | 'cycleVision'
  | 'cycleClass'
  | 'toggleFreeCam'
  | 'toggleThirdPerson'
  | 'dropMunition'
  | 'toggleRth'
  | 'deployRelay'
  | 'toggleIrLaser'
  | 'toggleSandbox'
  | 'toggleOperatorView'
  | 'toggleTargetLock'
  | 'nextSquadDrone'
  | 'selectSquad1'
  | 'selectSquad2'
  | 'selectSquad3'
  | 'designateArtillery'
  | 'reload'
  | 'interact'
  | 'gogglesOff';

/** Represents the state of the pointer (mouse/touch). */
export interface PointerState {
  /** Pointer position in NDC (-1..1). */
  nx: number;
  ny: number;
  /** Pointer position in client pixels (relative to container). */
  clientX: number;
  clientY: number;
  /** Accumulated mouse movement delta since last consumed frame. */
  dx: number;
  dy: number;
  /** Accumulated non-locked drag delta while LMB or RMB is held (for camera orbit/aim inside iframes). */
  dragDx: number;
  dragDy: number;
  /** Accumulated unlocked hover/aim mouse delta (for responsive 1:1 M4A1 mouse aiming without pointer lock). */
  freeDx: number;
  freeDy: number;
  /** Accumulated wheel delta. */
  wheelDelta: number;
  /** Primary button held down. */
  down: boolean;
  /** Right button held down. */
  rightDown: boolean;
  /** True when pointer is actively moving inside canvas. */
  active: boolean;
  /** True when browser pointer lock is active. */
  locked: boolean;
}

/** Snapshot of the input state at a given frame. */
export interface InputSnapshot {
  actions: Record<InputAction, boolean>;
  pointer: PointerState;
  analogMove?: {x: number; y: number};
  /** Edge-triggered counter for boost tap. */
  boostTrigger: number;
  /** Edge-triggered counter for landing / takeoff toggle (F / L key). */
  landTrigger: number;
  /** Edge-triggered counter specifically for F key (context-sensitive: IR laser in NVG, landing in Day/FLIR). */
  keyFTrigger: number;
  /** Edge-triggered counter specifically for L key (always ambush land/takeoff). */
  keyLTrigger: number;
  /** Edge-triggered counter for A key press (ambush land when throttle=0 near ground). */
  ambushATrigger: number;
  /** Edge-triggered counter for V key (cycle Daylight / NVG / Thermal). */
  visionTrigger: number;
  /** Edge-triggered counter for C key (switch Interceptor / Heavy FPV). */
  classTrigger: number;
  /** Edge-triggered counter for Tab key (toggle Free-Cam / Observer mode). */
  freeCamTrigger: number;
  /** Edge-triggered counter for Space / G key (bomber munition drop). */
  dropTrigger: number;
  /** Edge-triggered counter for T key (3rd-person inspection camera). */
  thirdPersonTrigger: number;
  /** Edge-triggered counter for H key (GPS Return-to-Home autopilot). */
  rthTrigger: number;
  /** Edge-triggered counter for R key (deploy/recall high-altitude Relay UAV in Radio mode). */
  relayTrigger: number;
  /** Edge-triggered counter for I key (toggle Night-Ops IR Illuminator / Laser Pointer). */
  irLaserTrigger: number;
  /** Edge-triggered counter for F1 key (toggle Custom Scenario / Sandbox Editor). */
  sandboxTrigger: number;
  /** Edge-triggered counter for O key (toggle 3D Operator Bunker/Van GCS view). */
  operatorViewTrigger: number;
  /** Edge-triggered counter for X key (Optical Target Lock / Terminal Guidance). */
  targetLockTrigger: number;
  /** Edge-triggered counter for N key (launch next ready drone in 3-drone squad). */
  nextSquadTrigger: number;
  /** Edge-triggered slot index (0/1/2) for Digit1/Digit2/Digit3 squad switching, -1 if none. */
  squadSlotRequest: number;
  /** Edge-triggered counter for R key while on foot (reload M4A1). */
  reloadTrigger: number;
  /** Edge-triggered counter for E key while on foot (open backpack / deploy mast). */
  interactTrigger: number;
  /** Edge-triggered counter for G key (exit FPV goggles back to infantry defense). */
  gogglesOffTrigger: number;
  /** Edge-triggered counter for left mouse click (shoot M4A1 / open backpack). */
  fireTrigger: number;
  /** Edge-triggered counter for Space jump on foot. */
  jumpTrigger: number;
}

const ACTION_CODES = new Map<string, InputAction>([
  ['ArrowLeft', 'left'],
  ['ArrowRight', 'right'],
  ['ArrowUp', 'tiltUp'],
  ['ArrowDown', 'tiltDown'],
  ['KeyA', 'left'],
  ['KeyD', 'right'],
  ['KeyW', 'up'],
  ['KeyS', 'down'],
  ['KeyQ', 'yawLeft'],
  ['KeyE', 'yawRight'],
  ['Enter', 'confirm'],
  ['Space', 'confirm'],
  ['Escape', 'cancel'],
  ['ShiftLeft', 'throttleUp'],
  ['ShiftRight', 'throttleUp'],
  ['ControlLeft', 'throttleDown'],
  ['ControlRight', 'throttleDown'],
  ['KeyF', 'land'],
  ['KeyL', 'land'],
  ['KeyG', 'dropMunition'],
  ['KeyV', 'cycleVision'],
  ['KeyC', 'cycleClass'],
  ['KeyT', 'toggleThirdPerson'],
  ['KeyH', 'toggleRth'],
  ['KeyR', 'deployRelay'],
  ['KeyI', 'toggleIrLaser'],
  ['KeyO', 'toggleOperatorView'],
  ['KeyX', 'toggleTargetLock'],
  ['KeyN', 'nextSquadDrone'],
  ['Digit1', 'selectSquad1'],
  ['Digit2', 'selectSquad2'],
  ['Digit3', 'selectSquad3'],
  ['KeyB', 'designateArtillery'],
  ['F1', 'toggleSandbox'],
  ['Tab', 'toggleFreeCam'],
]);

const ACTION_KEYS = new Map<string, InputAction>([
  ['arrowleft', 'left'],
  ['arrowright', 'right'],
  ['arrowup', 'tiltUp'],
  ['arrowdown', 'tiltDown'],
  ['a', 'left'],
  ['d', 'right'],
  ['w', 'up'],
  ['s', 'down'],
  ['q', 'yawLeft'],
  ['e', 'yawRight'],
  ['enter', 'confirm'],
  [' ', 'confirm'],
  ['escape', 'cancel'],
  ['shift', 'throttleUp'],
  ['control', 'throttleDown'],
  ['f', 'land'],
  ['l', 'land'],
  ['g', 'dropMunition'],
  ['v', 'cycleVision'],
  ['c', 'cycleClass'],
  ['t', 'toggleThirdPerson'],
  ['h', 'toggleRth'],
  ['r', 'deployRelay'],
  ['i', 'toggleIrLaser'],
  ['o', 'toggleOperatorView'],
  ['x', 'toggleTargetLock'],
  ['n', 'nextSquadDrone'],
  ['1', 'selectSquad1'],
  ['2', 'selectSquad2'],
  ['3', 'selectSquad3'],
  ['b', 'designateArtillery'],
  ['f1', 'toggleSandbox'],
  ['tab', 'toggleFreeCam'],
  // Russian layout fallback so Cyrillic keyboard always works
  ['ф', 'left'],
  ['в', 'right'],
  ['ц', 'up'],
  ['ы', 'down'],
  ['й', 'yawLeft'],
  ['у', 'yawRight'],
  ['а', 'land'],
  ['д', 'land'],
  ['п', 'dropMunition'],
  ['м', 'cycleVision'],
  ['с', 'cycleClass'],
  ['е', 'toggleThirdPerson'],
  ['р', 'toggleRth'],
  ['к', 'deployRelay'],
  ['ш', 'toggleIrLaser'],
  ['щ', 'toggleOperatorView'],
  ['ч', 'toggleTargetLock'],
  ['т', 'nextSquadDrone'],
  ['и', 'designateArtillery'],
]);

const SCROLL_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  ' ',
  'F1',
]);

const SCROLL_CODES = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Space',
  'F1',
]);

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT'
  );
}

function isVisibleElement(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;
  const style = window.getComputedStyle(el);
  return (
    style.visibility !== 'hidden' &&
    style.display !== 'none' &&
    !el.closest('[inert]')
  );
}

function shouldPreventScroll(event: KeyboardEvent): boolean {
  if (!SCROLL_KEYS.has(event.key) && !SCROLL_CODES.has(event.code)) {
    return false;
  }
  if (event.code === 'F1' || event.key === 'F1') {
    return true;
  }
  const active = document.activeElement;
  const isUiControlFocused =
    active instanceof HTMLElement &&
    active.matches(
      'button:not([disabled]), [data-tv-focusable], input, select, textarea',
    );
  if (isUiControlFocused) return false;
  return !Array.from(
    document.querySelectorAll<HTMLElement>(
      '[data-overlay-container], [data-tv-scope]',
    ),
  ).some(isVisibleElement);
}

function resolveKeyboardAction(event: KeyboardEvent): {
  action: InputAction;
  keyId: string;
} | null {
  const codeAction = event.code ? ACTION_CODES.get(event.code) : undefined;
  if (codeAction) {
    return {action: codeAction, keyId: event.code};
  }
  const normalizedKey = event.key.toLowerCase();
  const keyAction = ACTION_KEYS.get(normalizedKey);
  if (!keyAction) return null;
  return {action: keyAction, keyId: normalizedKey};
}

function createEmptyActions(): Record<InputAction, boolean> {
  return {
    left: false,
    right: false,
    up: false,
    down: false,
    yawLeft: false,
    yawRight: false,
    tiltUp: false,
    tiltDown: false,
    throttleUp: false,
    throttleDown: false,
    confirm: false,
    cancel: false,
    tap: false,
    boost: false,
    land: false,
    landAmbushA: false,
    cycleVision: false,
    cycleClass: false,
    toggleFreeCam: false,
    toggleThirdPerson: false,
    dropMunition: false,
    toggleRth: false,
    deployRelay: false,
    toggleIrLaser: false,
    toggleSandbox: false,
    toggleOperatorView: false,
    toggleTargetLock: false,
    nextSquadDrone: false,
    selectSquad1: false,
    selectSquad2: false,
    selectSquad3: false,
    designateArtillery: false,
    reload: false,
    interact: false,
    gogglesOff: false,
  };
}

export function createInitialInputSnapshot(): InputSnapshot {
  return {
    actions: createEmptyActions(),
    pointer: {
      nx: 0,
      ny: 0,
      clientX: 0,
      clientY: 0,
      dx: 0,
      dy: 0,
      dragDx: 0,
      dragDy: 0,
      freeDx: 0,
      freeDy: 0,
      wheelDelta: 0,
      down: false,
      rightDown: false,
      active: false,
      locked: false,
    },
    analogMove: {x: 0, y: 0},
    boostTrigger: 0,
    landTrigger: 0,
    keyFTrigger: 0,
    keyLTrigger: 0,
    ambushATrigger: 0,
    visionTrigger: 0,
    classTrigger: 0,
    freeCamTrigger: 0,
    dropTrigger: 0,
    thirdPersonTrigger: 0,
    rthTrigger: 0,
    relayTrigger: 0,
    irLaserTrigger: 0,
    sandboxTrigger: 0,
    operatorViewTrigger: 0,
    targetLockTrigger: 0,
    nextSquadTrigger: 0,
    squadSlotRequest: -1,
    reloadTrigger: 0,
    interactTrigger: 0,
    gogglesOffTrigger: 0,
    fireTrigger: 0,
    jumpTrigger: 0,
  };
}

function getPointerNDC(
  event: PointerEvent,
  container: HTMLElement,
): {nx: number; ny: number; clientX: number; clientY: number} {
  const rect = container.getBoundingClientRect();
  const width = rect.width || 1;
  const height = rect.height || 1;
  const clientX = event.clientX - rect.left;
  const clientY = event.clientY - rect.top;
  const nx = Math.max(-1, Math.min(1, (clientX / width) * 2 - 1));
  const ny = Math.max(-1, Math.min(1, -(clientY / height) * 2 + 1));
  return {nx, ny, clientX, clientY};
}

export function useInput(
  containerRef: RefObject<HTMLDivElement>,
  options: {
    enabled?: boolean;
    externalInputRef?: MutableRefObject<InputSnapshot>;
  } = {},
): MutableRefObject<InputSnapshot> {
  const {enabled = true, externalInputRef} = options;
  const internalInputRef = useRef<InputSnapshot>(createInitialInputSnapshot());
  const inputRef = externalInputRef ?? internalInputRef;

  useEffect(() => {
    if (!enabled) {
      Object.assign(inputRef.current, createInitialInputSnapshot());
      return;
    }

    const activePointers = new Map<number, number>();
    const heldKeysByAction = new Map<InputAction, Set<string>>();
    let hasPrevPointer = false;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.altKey) return;
      if (event.ctrlKey && event.code !== 'ControlLeft' && event.code !== 'ControlRight') {
        return;
      }
      if (isEditableTarget(event.target)) return;
      const resolved = resolveKeyboardAction(event);
      if (!resolved) return;
      if (shouldPreventScroll(event)) event.preventDefault();
      let held = heldKeysByAction.get(resolved.action);
      if (!held) {
        held = new Set<string>();
        heldKeysByAction.set(resolved.action, held);
      }
      held.add(resolved.keyId);
      inputRef.current.actions[resolved.action] = true;
      if (resolved.action === 'throttleUp') {
        inputRef.current.actions.boost = true;
      }
      if (!event.repeat && resolved.action === 'throttleUp') {
        inputRef.current.boostTrigger += 1;
      }
      if (!event.repeat && resolved.action === 'land') {
        const lowerKey = event.key.toLowerCase();
        const isF = event.code === 'KeyF' || lowerKey === 'f' || lowerKey === 'а';
        if (isF) {
          inputRef.current.keyFTrigger += 1;
        } else {
          inputRef.current.keyLTrigger += 1;
        }
        inputRef.current.landTrigger += 1;
      }
      if (!event.repeat && resolved.action === 'cycleVision') {
        inputRef.current.visionTrigger += 1;
      }
      if (!event.repeat && resolved.action === 'cycleClass') {
        inputRef.current.classTrigger += 1;
      }
      if (!event.repeat && resolved.action === 'toggleFreeCam') {
        event.preventDefault();
        inputRef.current.freeCamTrigger += 1;
      }
      if (!event.repeat && resolved.action === 'toggleThirdPerson') {
        inputRef.current.thirdPersonTrigger += 1;
      }
      if (!event.repeat && resolved.action === 'toggleRth') {
        inputRef.current.rthTrigger += 1;
      }
      if (!event.repeat && resolved.action === 'deployRelay') {
        inputRef.current.relayTrigger += 1;
        inputRef.current.reloadTrigger += 1;
      }
      if (!event.repeat && resolved.action === 'yawRight') {
        inputRef.current.interactTrigger += 1;
      }
      if (!event.repeat && resolved.action === 'dropMunition') {
        inputRef.current.gogglesOffTrigger += 1;
      }
      if (!event.repeat && resolved.action === 'confirm') {
        inputRef.current.jumpTrigger += 1;
      }
      if (!event.repeat && resolved.action === 'toggleIrLaser') {
        inputRef.current.irLaserTrigger += 1;
      }
      if (!event.repeat && resolved.action === 'toggleSandbox') {
        event.preventDefault();
        inputRef.current.sandboxTrigger += 1;
      }
      if (!event.repeat && resolved.action === 'toggleOperatorView') {
        inputRef.current.operatorViewTrigger += 1;
      }
      if (!event.repeat && resolved.action === 'toggleTargetLock') {
        inputRef.current.targetLockTrigger += 1;
      }
      if (!event.repeat && resolved.action === 'nextSquadDrone') {
        inputRef.current.nextSquadTrigger += 1;
      }
      if (!event.repeat && resolved.action === 'selectSquad1') {
        inputRef.current.squadSlotRequest = 0;
      } else if (!event.repeat && resolved.action === 'selectSquad2') {
        inputRef.current.squadSlotRequest = 1;
      } else if (!event.repeat && resolved.action === 'selectSquad3') {
        inputRef.current.squadSlotRequest = 2;
      }
      if (
        !event.repeat &&
        (resolved.action === 'dropMunition' ||
          event.code === 'Space' ||
          event.key === ' ')
      ) {
        inputRef.current.dropTrigger += 1;
      }
      if (
        event.code === 'KeyA' ||
        event.key.toLowerCase() === 'a' ||
        event.key.toLowerCase() === 'ф'
      ) {
        inputRef.current.actions.landAmbushA = true;
        if (!event.repeat) {
          inputRef.current.ambushATrigger += 1;
        }
      }
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      if (
        event.code === 'KeyA' ||
        event.key.toLowerCase() === 'a' ||
        event.key.toLowerCase() === 'ф'
      ) {
        inputRef.current.actions.landAmbushA = false;
      }
      const resolved = resolveKeyboardAction(event);
      if (!resolved) return;
      const held = heldKeysByAction.get(resolved.action);
      if (!held || !held.delete(resolved.keyId) || held.size > 0) return;
      inputRef.current.actions[resolved.action] = false;
      if (resolved.action === 'throttleUp' && !inputRef.current.pointer.rightDown) {
        inputRef.current.actions.boost = false;
      }
    };

    const container = containerRef.current;

    const handlePointerDown = (event: PointerEvent) => {
      if (!container) return;
      if (event.pointerType === 'touch') return;
      const pos = getPointerNDC(event, container);
      activePointers.set(event.pointerId, event.button);
      inputRef.current.pointer.nx = pos.nx;
      inputRef.current.pointer.ny = pos.ny;
      inputRef.current.pointer.clientX = pos.clientX;
      inputRef.current.pointer.clientY = pos.clientY;
      inputRef.current.pointer.active = true;
      if (event.button === 2) {
        inputRef.current.pointer.rightDown = true;
        inputRef.current.actions.boost = true;
        inputRef.current.boostTrigger += 1;
      } else if (event.button === 0) {
        inputRef.current.pointer.down = true;
        inputRef.current.actions.tap = true;
        inputRef.current.fireTrigger += 1;
      }
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (!container) return;
      if (event.pointerType === 'touch') return;
      const pos = getPointerNDC(event, container);
      const p = inputRef.current.pointer;
      const prevX = p.clientX;
      const prevY = p.clientY;
      p.nx = pos.nx;
      p.ny = pos.ny;
      p.clientX = pos.clientX;
      p.clientY = pos.clientY;
      p.active = true;
      if (document.pointerLockElement && (event.movementX || event.movementY)) {
        p.dx += event.movementX;
        p.dy += event.movementY;
      } else {
        const hasMove =
          hasPrevPointer &&
          (Math.abs(event.movementX) > 0 ||
            Math.abs(event.movementY) > 0 ||
            Math.abs(pos.clientX - prevX) > 0 ||
            Math.abs(pos.clientY - prevY) > 0);
        if (hasMove) {
          const mdx = event.movementX || pos.clientX - prevX;
          const mdy = event.movementY || pos.clientY - prevY;
          // Guard against huge browser warp jumps
          if (Math.abs(mdx) < 160 && Math.abs(mdy) < 160) {
            p.freeDx += mdx;
            p.freeDy += mdy;
            if (p.down || p.rightDown) {
              p.dragDx += mdx;
              p.dragDy += mdy;
            }
          }
        }
      }
      hasPrevPointer = true;
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      const btn = activePointers.get(event.pointerId);
      activePointers.delete(event.pointerId);
      if (btn === 2 || event.button === 2) {
        inputRef.current.pointer.rightDown = false;
        if (!heldKeysByAction.get('throttleUp')?.size) {
          inputRef.current.actions.boost = false;
        }
      } else if (btn === 0 || event.button === 0) {
        inputRef.current.pointer.down = false;
        inputRef.current.actions.tap = false;
      }
      if (!inputRef.current.pointer.down && !inputRef.current.pointer.rightDown) {
        inputRef.current.pointer.dragDx = 0;
        inputRef.current.pointer.dragDy = 0;
      }
    };

    const handlePointerLeave = () => {
      hasPrevPointer = false;
      if (!document.pointerLockElement) {
        inputRef.current.pointer.active = false;
        inputRef.current.pointer.freeDx = 0;
        inputRef.current.pointer.freeDy = 0;
      }
    };

    const handleWheel = (event: WheelEvent) => {
      if (!container) return;
      inputRef.current.pointer.wheelDelta += event.deltaY;
    };

    const handleContextMenu = (event: MouseEvent) => {
      event.preventDefault();
    };

    const handlePointerLockChange = () => {
      hasPrevPointer = false;
      inputRef.current.pointer.locked = Boolean(document.pointerLockElement);
      inputRef.current.pointer.dx = 0;
      inputRef.current.pointer.dy = 0;
      inputRef.current.pointer.freeDx = 0;
      inputRef.current.pointer.freeDy = 0;
    };

    const handleBlur = () => {
      hasPrevPointer = false;
      heldKeysByAction.clear();
      activePointers.clear();
      Object.assign(inputRef.current, createInitialInputSnapshot());
    };

    const gpHeldActions = new Set<InputAction>();
    const gpPrevButtons: boolean[] = [];
    let gpAnalogActive = false;

    const handleBlurWithGp = () => {
      gpHeldActions.clear();
      gpAnalogActive = false;
      handleBlur();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') handleBlurWithGp();
    };

    // --- Gamepad API polling (supports Mode-2 FPV RC transmitters & standard gamepads) ---
    let gpRafId = 0;

    const setGpAction = (action: InputAction, pressed: boolean) => {
      if (pressed) {
        if (!gpHeldActions.has(action)) {
          gpHeldActions.add(action);
          inputRef.current.actions[action] = true;
        }
      } else if (gpHeldActions.has(action)) {
        gpHeldActions.delete(action);
        if (!heldKeysByAction.get(action)?.size) {
          inputRef.current.actions[action] = false;
        }
      }
    };

    const pollGamepad = () => {
      const pads =
        typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function'
          ? navigator.getGamepads()
          : null;
      let pad: Gamepad | null = null;
      if (pads) {
        for (let i = 0; i < pads.length; i++) {
          if (pads[i] && pads[i]!.connected) {
            pad = pads[i];
            break;
          }
        }
      }

      if (pad) {
        const dz = 0.14;
        const ax = (idx: number) => {
          const v = pad!.axes[idx] ?? 0;
          return Math.abs(v) > dz ? v : 0;
        };
        const btn = (idx: number) => Boolean(pad!.buttons[idx]?.pressed);
        const btnEdge = (idx: number) => {
          const now = btn(idx);
          const prev = Boolean(gpPrevButtons[idx]);
          gpPrevButtons[idx] = now;
          return now && !prev;
        };

        // Mode-2 layout: Left stick = yaw/throttle, Right stick = roll/pitch
        const lx = ax(0);
        const ly = ax(1);
        const rx = ax(2);
        const ry = ax(3);

        setGpAction('yawLeft', lx < -dz);
        setGpAction('yawRight', lx > dz);
        setGpAction('throttleUp', ly < -dz || btn(7));
        setGpAction('throttleDown', ly > dz || btn(6));
        setGpAction('left', rx < -dz);
        setGpAction('right', rx > dz);
        setGpAction('up', ry < -dz);
        setGpAction('down', ry > dz);
        setGpAction('boost', btn(5) || (pad.buttons[7]?.value ?? 0) > 0.85);

        if (Math.hypot(lx, ly) > dz) {
          gpAnalogActive = true;
          inputRef.current.analogMove = {x: lx, y: ly};
        } else if (gpAnalogActive) {
          gpAnalogActive = false;
          inputRef.current.analogMove = {x: 0, y: 0};
        }

        // Standard face/shoulder buttons edge-triggered
        if (btnEdge(0)) {
          // A / Cross: Ambush Land / Takeoff or Jump on foot
          inputRef.current.landTrigger += 1;
          inputRef.current.keyLTrigger += 1;
          inputRef.current.jumpTrigger += 1;
        }
        if (btnEdge(1)) {
          // B / Circle: Cycle Day / NVG / Thermal FLIR
          inputRef.current.visionTrigger += 1;
        }
        if (btnEdge(2)) {
          // X / Square: Drop munition / Reload M4A1
          inputRef.current.dropTrigger += 1;
          inputRef.current.reloadTrigger += 1;
        }
        if (btnEdge(3)) {
          // Y / Triangle: Interact Backpack / Exit FPV goggles
          inputRef.current.interactTrigger += 1;
          inputRef.current.gogglesOffTrigger += 1;
        }
        if (btnEdge(5)) {
          // RB / R1: Boost / Fire M4A1
          inputRef.current.boostTrigger += 1;
          inputRef.current.fireTrigger += 1;
        }
        if (btnEdge(4)) {
          // LB / L1: Optical target lock
          inputRef.current.targetLockTrigger += 1;
        }
      } else if (gpHeldActions.size > 0 || gpAnalogActive) {
        gpHeldActions.forEach((act) => {
          if (!heldKeysByAction.get(act)?.size) {
            inputRef.current.actions[act] = false;
          }
        });
        gpHeldActions.clear();
        if (gpAnalogActive) {
          gpAnalogActive = false;
          inputRef.current.analogMove = {x: 0, y: 0};
        }
      }

      gpRafId = requestAnimationFrame(pollGamepad);
    };
    gpRafId = requestAnimationFrame(pollGamepad);

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlurWithGp);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    document.addEventListener('pointerlockchange', handlePointerLockChange);

    if (container) {
      container.addEventListener('pointerdown', handlePointerDown);
      container.addEventListener('pointermove', handlePointerMove);
      container.addEventListener('pointerleave', handlePointerLeave);
      container.addEventListener('wheel', handleWheel, {passive: true});
      container.addEventListener('contextmenu', handleContextMenu);
    }
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);

    return () => {
      cancelAnimationFrame(gpRafId);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlurWithGp);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      document.removeEventListener('pointerlockchange', handlePointerLockChange);
      if (container) {
        container.removeEventListener('pointerdown', handlePointerDown);
        container.removeEventListener('pointermove', handlePointerMove);
        container.removeEventListener('pointerleave', handlePointerLeave);
        container.removeEventListener('wheel', handleWheel);
        container.removeEventListener('contextmenu', handleContextMenu);
      }
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [containerRef, enabled, inputRef]);

  return inputRef;
}
