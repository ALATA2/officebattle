import './style.css';
import {
  APP_VERSION,
  ARENA_H,
  ARENA_W,
  BASE_MOVE_RANGE,
  COFFEE_INTERACT_CENTER,
  COFFEE_INTERACT_RADIUS,
  PLANNING_SECONDS,
  PLAYER_RADIUS,
  TRUCE_MOVE_BONUS,
  WEAPONS,
  WEAPON_ORDER,
  clamp,
  dist,
  isPositionWalkable,
  type PlayerState,
  type ReplayFrame,
  type RoomStateSnapshot,
  type ToiletMessage,
  type Vec2,
  type WeaponId,
} from '@office-mayhem/shared';
import { GameNetwork } from './network';
import { OfficeRenderer, type PlanningDraft } from './renderer';
import { sound } from './sound';

const net = new GameNetwork();

// DOM references
const screens = {
  home: document.getElementById('screen-home')!,
  lobby: document.getElementById('screen-lobby')!,
  game: document.getElementById('screen-game')!,
  end: document.getElementById('screen-end')!,
};

const inputNickname = document.getElementById('input-nickname') as HTMLInputElement;
const selectTurns = document.getElementById('select-turns') as HTMLSelectElement;
const inputCode = document.getElementById('input-code') as HTMLInputElement;
const btnCreate = document.getElementById('btn-create') as HTMLButtonElement;
const btnJoin = document.getElementById('btn-join') as HTMLButtonElement;
const homeError = document.getElementById('home-error')!;

const lobbyCode = document.getElementById('lobby-code')!;
const btnCopyLink = document.getElementById('btn-copy-link')!;
const copyFeedback = document.getElementById('copy-feedback')!;
const listTeamBlue = document.getElementById('list-team-blue')!;
const listTeamOrange = document.getElementById('list-team-orange')!;
const btnJoinBlue = document.getElementById('btn-join-blue')!;
const btnJoinOrange = document.getElementById('btn-join-orange')!;
const lobbyHostControls = document.getElementById('lobby-host-controls')!;
const btnAddBot = document.getElementById('btn-add-bot')!;
const btnRemoveBot = document.getElementById('btn-remove-bot')!;
const btnStartGame = document.getElementById('btn-start-game')!;
const lobbyWaitMsg = document.getElementById('lobby-wait-msg')!;
const lobbyError = document.getElementById('lobby-error')!;

const hudScoreBlue = document.getElementById('hud-score-blue')!;
const hudScoreOrange = document.getElementById('hud-score-orange')!;
const portraitsBlue = document.getElementById('portraits-blue')!;
const portraitsOrange = document.getElementById('portraits-orange')!;
const powerBarsEl = document.getElementById('power-bars')!;
const hudTurn = document.getElementById('hud-turn')!;
const hudTimer = document.getElementById('hud-timer')!;
const hudWind = document.getElementById('hud-wind')!;
const hudRoomCode = document.getElementById('hud-room-code')!;
const timerBarFill = document.getElementById('timer-bar-fill')!;
const gameBanner = document.getElementById('game-banner')!;
const coffeeBar = document.getElementById('coffee-bar')!;
const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const gestureHint = document.getElementById('gesture-hint')!;

const btnLaunch = document.getElementById('btn-launch') as HTMLButtonElement;
const btnPretend = document.getElementById('btn-pretend') as HTMLButtonElement;
const btnToilet = document.getElementById('btn-toilet') as HTMLButtonElement;
const btnOpenPhone = document.getElementById('btn-open-phone') as HTMLButtonElement;
const phoneBadge = document.getElementById('phone-badge')!;
const btnMuteChat = document.getElementById('btn-mute-chat') as HTMLButtonElement;
const btnMuteSfx = document.getElementById('btn-mute-sfx') as HTMLButtonElement;

const endWinnerTitle = document.getElementById('end-winner-title')!;
const endScoreBlue = document.getElementById('end-score-blue')!;
const endScoreOrange = document.getElementById('end-score-orange')!;
const endAwards = document.getElementById('end-awards')!;
const endStatsBody = document.getElementById('end-stats-body')!;
const btnRematch = document.getElementById('btn-rematch') as HTMLButtonElement;
const endWaitHost = document.getElementById('end-wait-host')!;
const btnBackHome = document.getElementById('btn-back-home') as HTMLButtonElement;

const modalPhone = document.getElementById('modal-phone')!;
const btnClosePhone = document.getElementById('btn-close-phone')!;
const phoneStatus = document.getElementById('phone-status')!;
const phoneMessagesEl = document.getElementById('phone-messages')!;
const phoneRecipient = document.getElementById('phone-recipient') as HTMLSelectElement;
const phoneInput = document.getElementById('phone-input') as HTMLInputElement;
const btnSendPhone = document.getElementById('btn-send-phone') as HTMLButtonElement;
const phoneQuota = document.getElementById('phone-quota')!;
const btnPhoneMuteToggle = document.getElementById('btn-phone-mute-toggle')!;
const toastEl = document.getElementById('toast')!;

const renderer = new OfficeRenderer(canvas);

let currentState: RoomStateSnapshot | null = null;
let lastTurnSeen = -1;
let lastPhaseSeen = '';
let serverClockOffsetMs = 0;

// Replay playback state
let replayStartedAt = 0;
let replayEventsPlayed = new Set<number>();
let toastTimeout: ReturnType<typeof setTimeout> | null = null;

// Toilet phone inbox
const toiletInbox: ToiletMessage[] = [];
let unreadMessages = 0;

// Local planning draft
const draft: PlanningDraft = {
  mode: 'throw',
  moveTo: { x: 180, y: 270 },
  weapon: 'paper',
  aimAngle: -Math.PI / 2,
  aimPower: 0.78,
  isDraggingAim: false,
};

function showScreen(name: keyof typeof screens) {
  Object.values(screens).forEach((el) => el.classList.remove('active'));
  screens[name].classList.add('active');
}

function showToast(msg: string, ms = 2600) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  if (toastTimeout) clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => toastEl.classList.add('hidden'), ms);
}

function getMe(): PlayerState | null {
  if (!currentState || !net.playerId) return null;
  return currentState.players.find((p) => p.id === net.playerId) ?? null;
}

function sanitizeLocalMove(me: PlayerState, desired: Vec2): Vec2 {
  const maxMove = BASE_MOVE_RANGE * (me.truceBuffActive ? TRUCE_MOVE_BONUS : 1);
  const dx = desired.x - me.x;
  const dy = desired.y - me.y;
  const d = Math.hypot(dx, dy);
  let tx = desired.x;
  let ty = desired.y;
  if (d > maxMove && d > 0.001) {
    tx = me.x + (dx / d) * maxMove;
    ty = me.y + (dy / d) * maxMove;
  }
  tx = clamp(tx, 12 + PLAYER_RADIUS, ARENA_W - 12 - PLAYER_RADIUS);
  ty = clamp(ty, 12 + PLAYER_RADIUS, ARENA_H - 12 - PLAYER_RADIUS);
  const steps = 14;
  let lastValid = { x: me.x, y: me.y };
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const cx = me.x + (tx - me.x) * t;
    const cy = me.y + (ty - me.y) * t;
    if (isPositionWalkable(cx, cy, PLAYER_RADIUS)) {
      lastValid = { x: cx, y: cy };
    } else {
      break;
    }
  }
  return lastValid;
}

function resetDraftForNewTurn(me: PlayerState) {
  draft.mode = 'throw';
  draft.moveTo = { x: me.x, y: me.y };
  draft.isDraggingAim = false;
  draft.aimAngle = me.team === 'blue' ? Math.PI / 2 : -Math.PI / 2;
  draft.aimPower = 0.8;
  // Fallback weapon if out of ammo
  if (!WEAPONS[draft.weapon].unlimited && (me.ammo[draft.weapon] ?? 0) <= 0) {
    draft.weapon = 'paper';
  }
}

function syncUI() {
  if (!currentState) return;
  const state = currentState;
  const me = getMe();

  if (state.phase === 'lobby') {
    showScreen('lobby');
    renderLobby(state, me);
    return;
  }

  if (state.phase === 'finished') {
    showScreen('end');
    renderEndScreen(state, me);
    return;
  }

  // Planning or Resolving
  showScreen('game');
  hudScoreBlue.textContent = String(state.scores.blue);
  hudScoreOrange.textContent = String(state.scores.orange);
  hudTurn.textContent = `${state.turn}/${state.maxTurns}`;
  hudWind.textContent = `💨 ${state.wind.label.replace('AC ', '')}`;
  hudRoomCode.textContent = state.code;

  // Render crisp custom 16-bit SVG portraits in top arcade bar
  const makePortraitSvg = (avatarIdx: number, team: 'blue' | 'orange') => {
    const hairs = ['#6b3a19', '#7c3f1d', '#4a2a14', '#9a3412', '#1f2937', '#581c87', '#374151', '#b45309'];
    const skins = ['#fbcaa0', '#f8c398', '#f3b78b', '#fde2c4', '#d9986b', '#f9c8a2', '#eab389', '#fae0c8'];
    const h = hairs[avatarIdx % hairs.length];
    const s = skins[avatarIdx % skins.length];
    const shirt = team === 'blue' ? '#3b82f6' : '#ef4444';
    const glasses = avatarIdx % 3 === 0 ? `<rect x="5" y="9" width="5" height="4" fill="none" stroke="#111" stroke-width="1.2"/><rect x="12" y="9" width="5" height="4" fill="none" stroke="#111" stroke-width="1.2"/>` : '';
    return `<svg viewBox="0 0 22 22"><rect width="22" height="22" fill="${team === 'blue' ? '#bfdbfe' : '#fecdd3'}"/><rect x="4" y="16" width="14" height="6" rx="2" fill="${shirt}" stroke="#111" stroke-width="1.4"/><circle cx="11" cy="11" r="6.5" fill="${s}" stroke="#111" stroke-width="1.4"/><path d="M4 10 C4 3 18 3 18 10 C15 7 7 7 4 10 Z" fill="${h}" stroke="#111" stroke-width="1.2"/><circle cx="8.5" cy="11" r="1.2" fill="#111"/><circle cx="13.5" cy="11" r="1.2" fill="#111"/>${glasses}</svg>`;
  };
  portraitsBlue.innerHTML = state.players
    .filter((p) => p.team === 'blue')
    .slice(0, 3)
    .map((p) => `<span class="portrait-chip" title="${escapeHtml(p.name)}">${makePortraitSvg(p.avatarIndex, 'blue')}</span>`)
    .join('');
  portraitsOrange.innerHTML = state.players
    .filter((p) => p.team === 'orange')
    .slice(0, 3)
    .map((p) => `<span class="portrait-chip" title="${escapeHtml(p.name)}">${makePortraitSvg(p.avatarIndex, 'orange')}</span>`)
    .join('');

  // Dynamic status / boss pill
  gameBanner.classList.remove('calm', 'truce');
  if (state.phase === 'planning' && state.bossPlan.active) {
    gameBanner.textContent = `👔 PASSA IL CAPO!`;
  } else if (me && me.trucePartnerId && me.truceTurnsLeft > 0) {
    const partner = state.players.find((p) => p.id === me.trucePartnerId);
    gameBanner.classList.add('truce');
    gameBanner.textContent = `🤝 TREGUA: ${partner?.name ?? '?'}`;
  } else if (state.phase === 'resolving' && state.lastResolution?.summaryLines.length) {
    gameBanner.classList.add('calm');
    gameBanner.textContent = state.lastResolution.summaryLines[0];
  } else {
    gameBanner.classList.add('calm');
    gameBanner.textContent =
      draft.mode === 'toilet'
        ? '🚽 In WC: apri 📱!'
        : draft.mode === 'pretend_work'
          ? '💻 Modalità lavoro!'
          : '🎯 Tocca e trascina';
  }

  // Update POTENZA 5-bar meter
  const activeBars = Math.max(1, Math.min(5, Math.round(draft.aimPower * 5)));
  powerBarsEl.querySelectorAll('.pbar').forEach((bar, idx) => {
    bar.classList.toggle('on', idx < activeBars);
  });

  // Coffee Pact Contextual Bar
  renderCoffeeBar(state, me);

  // Weapons ammo & active state
  if (me) {
    for (const wId of WEAPON_ORDER) {
      const btn = document.querySelector(`.weapon-btn[data-weapon="${wId}"]`) as HTMLButtonElement | null;
      const ammoEl = document.getElementById(`ammo-${wId}`);
      if (!btn || !ammoEl) continue;
      const spec = WEAPONS[wId];
      const count = me.ammo[wId] ?? 0;
      ammoEl.textContent = spec.unlimited ? '∞' : `x${count}`;
      btn.classList.toggle('active', draft.weapon === wId && draft.mode === 'throw');
      btn.classList.toggle('empty', !spec.unlimited && count <= 0);
      btn.disabled = state.phase !== 'planning' || (!spec.unlimited && count <= 0);
    }

    btnPretend.classList.toggle('selected', draft.mode === 'pretend_work');
    btnToilet.classList.toggle('selected', draft.mode === 'toilet');
    btnPretend.disabled = state.phase !== 'planning';
    btnToilet.disabled = state.phase !== 'planning';

    btnLaunch.disabled = state.phase !== 'planning';
    const launchTxt = btnLaunch.querySelector('.launch-txt');
    if (state.phase === 'resolving') {
      if (launchTxt) launchTxt.textContent = 'AZIONE...';
      btnLaunch.classList.remove('ready');
    } else if (me.ready) {
      if (launchTxt) launchTxt.textContent = 'PRONTO ✓';
      btnLaunch.classList.add('ready');
    } else if (draft.mode === 'pretend_work') {
      if (launchTxt) launchTxt.textContent = 'LAVORA!';
      btnLaunch.classList.remove('ready');
    } else if (draft.mode === 'toilet') {
      if (launchTxt) launchTxt.textContent = 'IN WC!';
      btnLaunch.classList.remove('ready');
    } else {
      if (launchTxt) launchTxt.textContent = 'LANCIA!';
      btnLaunch.classList.remove('ready');
    }

    btnMuteChat.classList.toggle('muted', me.toiletMuted);
    btnPhoneMuteToggle.textContent = me.toiletMuted ? 'Riattiva notifiche' : 'Silenzia notifiche';
    gestureHint.textContent =
      state.phase === 'resolving'
        ? 'Risoluzione turno in corso...'
        : draft.mode === 'toilet'
          ? 'Pausa Toilette: apri 📱 per messaggiare!'
          : draft.mode === 'pretend_work'
            ? 'Modalità lavoro: sicuro dal Capo!'
            : 'Tocca: muovi • Trascina: mira • LANCIA!';
  }

  updatePhoneModalUI();
}

function renderLobby(state: RoomStateSnapshot, me: PlayerState | null) {
  lobbyCode.textContent = state.code;
  listTeamBlue.innerHTML = '';
  listTeamOrange.innerHTML = '';

  for (const p of state.players) {
    const li = document.createElement('li');
    const tags = [
      p.isHost ? '👑' : '',
      p.isBot ? '🤖' : '',
      p.id === net.playerId ? '(Tu)' : '',
      !p.connected && !p.isBot ? '⚠️' : '',
    ]
      .filter(Boolean)
      .join(' ');
    li.innerHTML = `<span>${escapeHtml(p.name)}</span><span>${tags}</span>`;
    if (p.team === 'blue') listTeamBlue.appendChild(li);
    else listTeamOrange.appendChild(li);
  }

  const isHost = Boolean(me?.isHost);
  lobbyHostControls.classList.toggle('hidden', !isHost);
  lobbyWaitMsg.classList.toggle('hidden', isHost);
}

function renderCoffeeBar(state: RoomStateSnapshot, me: PlayerState | null) {
  coffeeBar.innerHTML = '';
  if (!me || state.phase !== 'planning' || me.ko || me.truceTurnsLeft > 0) {
    coffeeBar.classList.add('hidden');
    return;
  }

  // Incoming pact proposal for me
  const incoming = state.pactProposals.find((pp) => pp.toPlayerId === me.id);
  if (incoming) {
    const sender = state.players.find((p) => p.id === incoming.fromPlayerId);
    coffeeBar.classList.remove('hidden');
    coffeeBar.innerHTML = `<span>☕ ${escapeHtml(sender?.name ?? '?')} propone TREGUA!</span>`;
    const btn = document.createElement('button');
    btn.className = 'btn btn-primary btn-xs';
    btn.textContent = 'ACCETTA ☕';
    btn.onclick = async () => {
      const res = await net.acceptCoffeePact(incoming.id);
      if (res.ok) {
        sound.playChime();
        showToast('Patto al caffè stretto! Tregua per 1 turno +5 pt!');
      } else if (res.error) {
        showToast(res.error);
      }
    };
    coffeeBar.appendChild(btn);
    return;
  }

  // Check if I'm near coffee machine AND another player is also near it
  if (dist(me, COFFEE_INTERACT_CENTER) <= COFFEE_INTERACT_RADIUS) {
    const nearby = state.players.find(
      (p) =>
        p.id !== me.id &&
        !p.ko &&
        p.truceTurnsLeft <= 0 &&
        dist(p, COFFEE_INTERACT_CENTER) <= COFFEE_INTERACT_RADIUS
    );
    if (nearby) {
      const alreadySent = state.pactProposals.some(
        (pp) => pp.fromPlayerId === me.id && pp.toPlayerId === nearby.id
      );
      coffeeBar.classList.remove('hidden');
      coffeeBar.innerHTML = `<span>☕ Vicino a ${escapeHtml(nearby.name)}!</span>`;
      const btn = document.createElement('button');
      btn.className = 'btn btn-warn btn-xs';
      btn.textContent = alreadySent ? 'IN ATTESA...' : 'PROPONI PATTO ☕';
      btn.disabled = alreadySent;
      btn.onclick = async () => {
        const res = await net.proposeCoffeePact(nearby.id);
        if (res.ok) {
          sound.playChime();
          showToast(`Proposta di tregua inviata a ${nearby.name}!`);
        } else if (res.error) {
          showToast(res.error);
        }
      };
      coffeeBar.appendChild(btn);
      return;
    }
  }

  coffeeBar.classList.add('hidden');
}

function renderEndScreen(state: RoomStateSnapshot, me: PlayerState | null) {
  endScoreBlue.textContent = String(state.scores.blue);
  endScoreOrange.textContent = String(state.scores.orange);

  if (state.winner === 'blue') {
    endWinnerTitle.textContent = 'VINCE SQUADRA BLU!';
    endWinnerTitle.style.color = '#38bdf8';
  } else if (state.winner === 'orange') {
    endWinnerTitle.textContent = 'VINCE SQUADRA ARANCIO!';
    endWinnerTitle.style.color = '#fb923c';
  } else {
    endWinnerTitle.textContent = 'PAREGGIO IN UFFICIO!';
    endWinnerTitle.style.color = '#facc15';
  }

  // Fun Awards
  const players = [...state.players];
  const topScorer = [...players].sort((a, b) => b.stats.pointsContributed - a.stats.pointsContributed)[0];
  const bounceKing = [...players].sort((a, b) => b.stats.bounceHits - a.stats.bounceHits)[0];
  const mostCaught = [...players].sort((a, b) => b.stats.caughtByBoss - a.stats.caughtByBoss)[0];
  const chaosKing = [...players].sort((a, b) => b.stats.propsKnocked - a.stats.propsKnocked)[0];

  const awards: string[] = [];
  if (topScorer && topScorer.stats.pointsContributed > 0) {
    awards.push(`🎯 Miglior Lanciatore: ${topScorer.name} (${topScorer.stats.pointsContributed} pt)`);
  }
  if (bounceKing && bounceKing.stats.bounceHits > 0) {
    awards.push(`➰ Re dei Rimbalzi: ${bounceKing.name} (${bounceKing.stats.bounceHits})`);
  }
  if (mostCaught && mostCaught.stats.caughtByBoss > 0) {
    awards.push(`👔 Più Sgamato: ${mostCaught.name} (${mostCaught.stats.caughtByBoss}x)`);
  }
  if (chaosKing && chaosKing.stats.propsKnocked > 0) {
    awards.push(`🪴 Caos in Ufficio: ${chaosKing.name} (${chaosKing.stats.propsKnocked})`);
  }
  if (awards.length === 0) {
    awards.push('☕ Giornata tranquilla in ufficio!');
  }

  endAwards.innerHTML = awards.map((a) => `<div class="award-chip">${escapeHtml(a)}</div>`).join('');

  endStatsBody.innerHTML = players
    .sort((a, b) => b.stats.pointsContributed - a.stats.pointsContributed)
    .map(
      (p) => `
      <tr>
        <td style="color:${p.team === 'blue' ? '#38bdf8' : '#fb923c'}">${escapeHtml(p.name)}</td>
        <td>${p.stats.hits}</td>
        <td>${p.stats.bounceHits}</td>
        <td>${p.stats.caughtByBoss}</td>
        <td><strong>${p.stats.pointsContributed}</strong></td>
      </tr>
    `
    )
    .join('');

  const isHost = Boolean(me?.isHost);
  btnRematch.classList.toggle('hidden', !isHost);
  endWaitHost.classList.toggle('hidden', isHost);
}

function updatePhoneModalUI() {
  const state = currentState;
  const me = getMe();
  if (!state || !me) return;

  const canSend = me.inToilet || draft.mode === 'toilet';
  const remaining = me.inToilet ? me.toiletMessagesLeft : draft.mode === 'toilet' ? Math.max(me.toiletMessagesLeft, 2) : 0;

  phoneStatus.textContent = canSend
    ? 'Sei in Toilette! Invia un messaggio privato:'
    : 'Vai in Toilette (🚽) per inviare messaggi segreti!';

  phoneQuota.textContent = `Rimasti: ${remaining}/2`;
  btnSendPhone.disabled = !canSend || remaining <= 0;
  phoneInput.disabled = !canSend || remaining <= 0;

  // Populate recipients
  const prevVal = phoneRecipient.value;
  phoneRecipient.innerHTML = '';
  for (const p of state.players) {
    if (p.id === me.id) continue;
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = `${p.name} (${p.team === 'blue' ? 'Blu' : 'Arancio'})`;
    phoneRecipient.appendChild(opt);
  }
  if (prevVal && [...phoneRecipient.options].some((o) => o.value === prevVal)) {
    phoneRecipient.value = prevVal;
  }

  phoneMessagesEl.innerHTML =
    toiletInbox.length === 0
      ? '<div style="color:#64748b;text-align:center;margin-top:45px;font-size:16px">Nessun messaggio ancora...</div>'
      : toiletInbox
          .map((m) => {
            const mine = m.fromPlayerId === me.id;
            const target = state.players.find((p) => p.id === m.toPlayerId);
            return `
            <div class="msg-bubble ${mine ? 'mine' : ''}">
              <div class="msg-meta">${mine ? `Tu → ${escapeHtml(target?.name ?? '?')}` : `${escapeHtml(m.fromName)} → Tu`}</div>
              <div>${escapeHtml(m.text)}</div>
            </div>
          `;
          })
          .join('');
  phoneMessagesEl.scrollTop = phoneMessagesEl.scrollHeight;
  phoneBadge.classList.toggle('hidden', unreadMessages === 0);
}

function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

// ==========================================
// NETWORK LISTENERS
// ==========================================
net.onState((state) => {
  serverClockOffsetMs = state.serverNow - Date.now();
  const prevPhase = lastPhaseSeen;
  const prevTurn = lastTurnSeen;
  currentState = state;
  lastPhaseSeen = state.phase;
  lastTurnSeen = state.turn;

  const me = getMe();

  if (state.phase === 'planning' && (prevTurn !== state.turn || prevPhase !== 'planning')) {
    if (me) resetDraftForNewTurn(me);
    if (state.bossPlan.active) {
      sound.playBossAlarm();
    }
  }

  if (state.phase === 'resolving' && prevPhase !== 'resolving') {
    replayStartedAt = performance.now();
    replayEventsPlayed.clear();
    sound.playThrow();
  }

  if (state.phase === 'finished' && prevPhase !== 'finished') {
    sound.playChime();
  }

  syncUI();
});

net.onToiletMessage((msg) => {
  toiletInbox.push(msg);
  const me = getMe();
  if (msg.fromPlayerId !== me?.id) {
    sound.playPhoneBuzz();
    if (modalPhone.classList.contains('hidden')) {
      unreadMessages += 1;
      showToast(`📱 ${msg.fromName}: "${msg.text}"`, 4000);
    }
  }
  updatePhoneModalUI();
});

// Auto-reconnect on socket drop or page reload if session exists
net.onReconnect(() => {
  if (net.roomCode && inputNickname.value.trim()) {
    net.joinRoom(net.roomCode, inputNickname.value.trim()).then((res) => {
      if (res.ok && res.state) {
        currentState = res.state;
        syncUI();
      }
    });
  }
});

// ==========================================
// CANVAS POINTER (TOUCH + MOUSE) CONTROLS
// ==========================================
let pointerDown = false;
let pointerStart: Vec2 = { x: 0, y: 0 };
let pointerDragged = false;

function clientToArena(ev: PointerEvent): Vec2 {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((ev.clientX - rect.left) / rect.width) * ARENA_W,
    y: ((ev.clientY - rect.top) / rect.height) * ARENA_H,
  };
}

canvas.addEventListener('pointerdown', (ev) => {
  if (!currentState || currentState.phase !== 'planning') return;
  const me = getMe();
  if (!me || me.ko) return;
  canvas.setPointerCapture(ev.pointerId);
  pointerDown = true;
  pointerDragged = false;
  pointerStart = clientToArena(ev);
});

canvas.addEventListener('pointermove', (ev) => {
  if (!pointerDown || !currentState || currentState.phase !== 'planning') return;
  const me = getMe();
  if (!me || me.ko) return;
  const pos = clientToArena(ev);
  if (dist(pointerStart, pos) > 10) {
    pointerDragged = true;
    draft.mode = 'throw';
    draft.isDraggingAim = true;
    const dx = pos.x - draft.moveTo.x;
    const dy = pos.y - draft.moveTo.y;
    const d = Math.hypot(dx, dy);
    if (d > 4) {
      draft.aimAngle = Math.atan2(dy, dx);
      draft.aimPower = clamp(d / 140, 0.25, 1.0);
      const activeBars = Math.max(1, Math.min(5, Math.round(draft.aimPower * 5)));
      powerBarsEl.querySelectorAll('.pbar').forEach((bar, idx) => {
        bar.classList.toggle('on', idx < activeBars);
      });
    }
  }
});

canvas.addEventListener('pointerup', (ev) => {
  if (!pointerDown) return;
  pointerDown = false;
  const pos = clientToArena(ev);
  const me = getMe();
  if (!currentState || currentState.phase !== 'planning' || !me || me.ko) {
    draft.isDraggingAim = false;
    return;
  }

  if (!pointerDragged) {
    // Quick tap -> set move destination!
    if (draft.mode === 'toilet') draft.mode = 'throw';
    draft.moveTo = sanitizeLocalMove(me, pos);
    syncUI();
  } else {
    draft.isDraggingAim = false;
    syncUI();
  }
});

canvas.addEventListener('pointercancel', () => {
  pointerDown = false;
  draft.isDraggingAim = false;
});

// ==========================================
// BUTTON HANDLERS
// ==========================================
btnCreate.addEventListener('click', async () => {
  const name = inputNickname.value.trim();
  if (!name) {
    homeError.textContent = 'Inserisci un nickname prima di iniziare!';
    homeError.classList.remove('hidden');
    return;
  }
  homeError.classList.add('hidden');
  btnCreate.disabled = true;
  const res = await net.createRoom(name, Number(selectTurns.value));
  btnCreate.disabled = false;
  if (!res.ok || !res.state) {
    homeError.textContent = res.error || 'Errore nella creazione della stanza.';
    homeError.classList.remove('hidden');
    return;
  }
  currentState = res.state;
  updateUrlRoomCode(res.code!);
  syncUI();
});

btnJoin.addEventListener('click', async () => {
  const name = inputNickname.value.trim();
  const code = inputCode.value.trim().toUpperCase();
  if (!name) {
    homeError.textContent = 'Inserisci un nickname!';
    homeError.classList.remove('hidden');
    return;
  }
  if (!code) {
    homeError.textContent = 'Inserisci il codice stanza!';
    homeError.classList.remove('hidden');
    return;
  }
  homeError.classList.add('hidden');
  btnJoin.disabled = true;
  const res = await net.joinRoom(code, name);
  btnJoin.disabled = false;
  if (!res.ok || !res.state) {
    homeError.textContent = res.error || 'Impossibile entrare nella stanza.';
    homeError.classList.remove('hidden');
    return;
  }
  currentState = res.state;
  updateUrlRoomCode(res.code!);
  syncUI();
});

btnCopyLink.addEventListener('click', async () => {
  if (!currentState) return;
  const url = `${window.location.origin}${window.location.pathname}?room=${currentState.code}`;
  try {
    await navigator.clipboard.writeText(url);
    copyFeedback.classList.remove('hidden');
    setTimeout(() => copyFeedback.classList.add('hidden'), 2500);
  } catch {
    showToast(`Condividi codice: ${currentState.code}`);
  }
});

btnJoinBlue.addEventListener('click', () => net.switchTeam('blue'));
btnJoinOrange.addEventListener('click', () => net.switchTeam('orange'));
btnAddBot.addEventListener('click', () => net.addBot());
btnRemoveBot.addEventListener('click', () => net.removeBot());

btnStartGame.addEventListener('click', async () => {
  lobbyError.classList.add('hidden');
  const res = await net.startGame();
  if (!res.ok && res.error) {
    lobbyError.textContent = res.error;
    lobbyError.classList.remove('hidden');
  }
});

btnRematch.addEventListener('click', async () => {
  const res = await net.startGame();
  if (!res.ok && res.error) showToast(res.error);
});

btnBackHome.addEventListener('click', () => {
  net.clearSavedRoom();
  window.location.href = window.location.pathname;
});

document.querySelectorAll<HTMLButtonElement>('.dpad-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!currentState || currentState.phase !== 'planning') return;
    const me = getMe();
    if (!me || me.ko) return;
    const step = 22;
    const dir = btn.dataset.dir;
    const desired = { x: draft.moveTo.x, y: draft.moveTo.y };
    if (dir === 'up') desired.y -= step;
    if (dir === 'down') desired.y += step;
    if (dir === 'left') desired.x -= step;
    if (dir === 'right') desired.x += step;
    if (draft.mode === 'toilet') draft.mode = 'throw';
    draft.moveTo = sanitizeLocalMove(me, desired);
    syncUI();
  });
});

document.querySelectorAll<HTMLButtonElement>('.weapon-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const w = btn.dataset.weapon as WeaponId;
    if (!WEAPONS[w]) return;
    draft.weapon = w;
    draft.mode = 'throw';
    syncUI();
  });
});

btnPretend.addEventListener('click', () => {
  draft.mode = draft.mode === 'pretend_work' ? 'throw' : 'pretend_work';
  syncUI();
});

btnToilet.addEventListener('click', async () => {
  draft.mode = draft.mode === 'toilet' ? 'throw' : 'toilet';
  syncUI();
  if (draft.mode === 'toilet') {
    // Immediately submit toilet mode & open phone!
    await net.submitAction({
      mode: 'toilet',
      moveTo: draft.moveTo,
      weapon: draft.weapon,
      aimAngle: draft.aimAngle,
      aimPower: draft.aimPower,
    });
    modalPhone.classList.remove('hidden');
    unreadMessages = 0;
    updatePhoneModalUI();
  }
});

btnLaunch.addEventListener('click', async () => {
  if (!currentState || currentState.phase !== 'planning') return;
  const res = await net.submitAction({
    mode: draft.mode,
    moveTo: draft.moveTo,
    weapon: draft.weapon,
    aimAngle: draft.aimAngle,
    aimPower: draft.aimPower,
  });
  if (!res.ok && res.error) {
    showToast(res.error);
  } else {
    sound.playChime();
    syncUI();
  }
});

btnOpenPhone.addEventListener('click', () => {
  unreadMessages = 0;
  modalPhone.classList.remove('hidden');
  updatePhoneModalUI();
});

btnClosePhone.addEventListener('click', () => {
  modalPhone.classList.add('hidden');
});

btnMuteChat.addEventListener('click', () => {
  net.toggleToiletMute();
  showToast('Preferenza notifiche chat WC aggiornata!');
});

btnPhoneMuteToggle.addEventListener('click', () => {
  net.toggleToiletMute();
});

btnMuteSfx.addEventListener('click', () => {
  sound.muted = !sound.muted;
  btnMuteSfx.textContent = sound.muted ? '🔇' : '🔊';
  btnMuteSfx.classList.toggle('muted', sound.muted);
});

document.querySelectorAll<HTMLButtonElement>('.chip-btn').forEach((chip) => {
  chip.addEventListener('click', () => {
    phoneInput.value = chip.dataset.text || '';
    phoneInput.focus();
  });
});

btnSendPhone.addEventListener('click', async () => {
  const toId = phoneRecipient.value;
  const text = phoneInput.value.trim();
  if (!toId || !text) return;
  const res = await net.sendToiletMessage(toId, text);
  if (res.ok) {
    phoneInput.value = '';
    sound.playPhoneBuzz();
    showToast('Messaggio segreto inviato!');
  } else if (res.error) {
    showToast(res.error);
  }
});

function updateUrlRoomCode(code: string) {
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('room', code);
    window.history.replaceState({}, '', url.toString());
  } catch {
    // Ignore inside Capacitor file:// scheme
  }
}

// ==========================================
// MAIN RENDER & TIMER LOOP
// ==========================================
function loop(now: number) {
  if (currentState && (currentState.phase === 'planning' || currentState.phase === 'resolving')) {
    // Update countdown timer bar
    const estServerNow = Date.now() + serverClockOffsetMs;
    const remMs = Math.max(0, currentState.phaseEndsAt - estServerNow);
    if (currentState.phase === 'planning') {
      const secs = Math.ceil(remMs / 1000);
      hudTimer.textContent = `00:${String(secs).padStart(2, '0')}`;
      const pct = clamp((remMs / (PLANNING_SECONDS * 1000)) * 100, 0, 100);
      timerBarFill.style.width = `${pct}%`;
      timerBarFill.style.background =
        secs <= 3 ? '#ef4444' : secs <= 6 ? '#facc15' : 'linear-gradient(90deg, #4ade80, #facc15)';
    } else {
      hudTimer.textContent = 'GO!';
      timerBarFill.style.width = '100%';
      timerBarFill.style.background = '#38bdf8';
    }

    // Compute active replay frame if resolving
    let replayFrame: ReplayFrame | null = null;
    if (currentState.phase === 'resolving' && currentState.lastResolution) {
      const res = currentState.lastResolution;
      const elapsedSec = (now - replayStartedAt) / 1000;
      const tickIndex = clamp(Math.floor(elapsedSec * res.tickRate), 0, res.frames.length - 1);
      replayFrame = res.frames[tickIndex] ?? null;

      // Trigger events up to tickIndex
      for (let i = 0; i < res.events.length; i++) {
        if (replayEventsPlayed.has(i)) continue;
        const ev = res.events[i];
        if (ev.tick <= tickIndex) {
          replayEventsPlayed.add(i);
          renderer.addFloatingText(ev.x, ev.y, ev.text, ev.color);
          if (ev.kind === 'hit' || ev.kind === 'ko') {
            sound.playHit();
            renderer.burstParticles(ev.x, ev.y, ev.color, ev.kind === 'ko' ? 18 : 10);
            renderer.triggerShake(ev.kind === 'ko' ? 280 : 140);
          } else if (ev.kind === 'bounce') {
            sound.playBounce();
            renderer.burstParticles(ev.x, ev.y, '#facc15', 6);
          } else if (ev.kind === 'puddle' || ev.kind === 'slip') {
            sound.playSplash();
            renderer.burstParticles(ev.x, ev.y, '#92400e', 10);
          } else if (ev.kind === 'boss_caught') {
            sound.playBossAlarm();
            renderer.triggerShake(320);
          } else if (ev.kind === 'prop_hit') {
            sound.playHit();
            renderer.burstParticles(ev.x, ev.y, '#4ade80', 8);
          }
        }
      }
    }

    renderer.render(currentState, net.playerId, draft, replayFrame, now);
  }
  requestAnimationFrame(loop);
}

// ==========================================
// INITIALIZATION
// ==========================================
function init() {
  const versionBadge = document.getElementById('version-badge');
  if (versionBadge) versionBadge.textContent = APP_VERSION;

  const savedName = net.getSavedName();
  if (savedName) inputNickname.value = savedName;

  const params = new URLSearchParams(window.location.search);
  const urlRoom = params.get('room');
  if (urlRoom) {
    inputCode.value = urlRoom.toUpperCase();
    // Attempt seamless auto-rejoin if same saved room & token exist
    const savedRoom = net.getSavedRoom();
    if (savedRoom === urlRoom.toUpperCase() && savedName && net.getSavedToken()) {
      net.joinRoom(urlRoom.toUpperCase(), savedName).then((res) => {
        if (res.ok && res.state) {
          currentState = res.state;
          syncUI();
          showToast('Riconnesso alla partita!');
        }
      });
    }
  }

  requestAnimationFrame(loop);
}

init();
