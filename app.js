/* ==========================================================
   Sorteador de Times de Vôlei
   ========================================================== */

const STORAGE_KEY = "sorteador-volei-v1";
const TEAM_COLORS = ["#ffb020", "#3dd6c6", "#a78bfa", "#ff6b9a", "#5aa9ff", "#7ee081", "#ff8a4c", "#f5d547"];
const DEFAULT_LEVEL = 3;

const state = {
  players: [],   // { id, name, level (1-5), present (bool) }
  teamSize: 4,
  useLevels: true, // false = sorteio aleatório, sem estrelas
  lastTeams: null,
};

/* ---------- Helpers ---------- */
const $ = (sel) => document.querySelector(sel);
const uid = () => Math.random().toString(36).slice(2, 10);
const norm = (s) => s.trim().toLowerCase();
const escapeHtml = (s) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clampLevel = (n) => Math.min(5, Math.max(1, Math.round(n) || DEFAULT_LEVEL));
const fmt = (n) => n.toFixed(1).replace(".", ",");

function toast(msg) {
  const el = $("#toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove("show"), 2200);
}

/* ---------- Persistência ---------- */
function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ players: state.players, teamSize: state.teamSize, useLevels: state.useLevels }));
}
function load() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (data && Array.isArray(data.players)) {
      state.players = data.players.map((p) => ({
        id: p.id || uid(),
        name: String(p.name),
        level: clampLevel(p.level),
        present: p.present !== false,
      }));
    }
    if (data && [2, 3, 4, 5].includes(data.teamSize)) state.teamSize = data.teamSize;
    if (data && typeof data.useLevels === "boolean") state.useLevels = data.useLevels;
  } catch (_) { /* ignora dados corrompidos */ }
}

/* ---------- Jogadores ---------- */
function addPlayer(name, level = DEFAULT_LEVEL) {
  name = name.trim().replace(/\s+/g, " ");
  if (!name) return false;
  if (state.players.some((p) => norm(p.name) === norm(name))) return false;
  state.players.push({ id: uid(), name, level: clampLevel(level), present: true });
  return true;
}

/** Interpreta uma linha de lista colada: "1. Ana 4", "- João - 2", "Pedro;5", "Maria (3)" */
function parseLine(line) {
  let s = line
    .replace(/[\p{Extended_Pictographic}️‍]/gu, "") // emojis
    .replace(/^\s*(\d+\s*[.)\-:]|[•\-*–])\s*/, "")              // numeração / marcadores
    .trim();
  if (!s) return null;
  let level = DEFAULT_LEVEL;
  const m = s.match(/^(.*?)[\s\-;,:|/(]+([1-5])\)?\s*$/);
  if (m && m[1].trim()) {
    s = m[1].trim();
    level = Number(m[2]);
  }
  return { name: s, level };
}

/* ---------- Estrelas ---------- */
function starsWidget(container, value, onChange, small = false) {
  container.innerHTML = "";
  container.classList.toggle("small", small);
  for (let i = 1; i <= 5; i++) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = "★";
    b.title = `Nível ${i}`;
    b.className = i <= value ? "on" : "";
    b.addEventListener("click", () => onChange(i));
    b.addEventListener("mouseenter", () =>
      [...container.children].forEach((c, idx) => c.classList.toggle("on", idx < i)));
    container.appendChild(b);
  }
  container.onmouseleave = () =>
    [...container.children].forEach((c, idx) => c.classList.toggle("on", idx < value));
}

const staticStars = (n) => `<span class="stars-static">${"★".repeat(n)}<span class="off">${"★".repeat(5 - n)}</span></span>`;

/* ---------- Sorteio ---------- */
function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Tamanhos dos times: N completos + 1 incompleto (se sobrar alguém). */
function teamSizes(n, k) {
  const sizes = Array(Math.floor(n / k)).fill(k);
  if (n % k) sizes.push(n % k);
  return sizes;
}

const avg = (team) => team.reduce((s, p) => s + p.level, 0) / team.length;

/** Custo = variância das médias dos times (quanto menor, mais equilibrado). */
function cost(teams) {
  const avgs = teams.map(avg);
  const m = avgs.reduce((a, b) => a + b, 0) / avgs.length;
  return avgs.reduce((s, a) => s + (a - m) ** 2, 0);
}

function drawTeams(players, k) {
  const sizes = teamSizes(players.length, k);
  const T = sizes.length;

  // 1) embaralha e ordena por nível (sort é estável → mesmo nível fica em ordem aleatória)
  const sorted = shuffle(players).sort((a, b) => b.level - a.level);

  // 2) distribuição em serpentina, respeitando a capacidade de cada time
  const teams = sizes.map(() => []);
  const order = shuffle([...Array(T).keys()]); // ordem aleatória dos times
  let idx = 0, dir = 1;
  for (const p of sorted) {
    let guard = 0;
    while (teams[order[idx]].length >= sizes[order[idx]] && guard++ < T * 2) {
      idx += dir;
      if (idx >= T || idx < 0) { dir = -dir; idx += dir; }
    }
    teams[order[idx]].push(p);
    idx += dir;
    if (idx >= T || idx < 0) { dir = -dir; idx += dir; }
  }

  // 3) refinamento por trocas: troca jogadores entre times se melhorar o equilíbrio
  let best = cost(teams);
  for (let pass = 0; pass < 60; pass++) {
    let improved = false;
    const pairs = [];
    for (let a = 0; a < T; a++)
      for (let b = a + 1; b < T; b++)
        for (let i = 0; i < teams[a].length; i++)
          for (let j = 0; j < teams[b].length; j++)
            if (teams[a][i].level !== teams[b][j].level) pairs.push([a, i, b, j]);

    for (const [a, i, b, j] of shuffle(pairs)) {
      [teams[a][i], teams[b][j]] = [teams[b][j], teams[a][i]];
      const c = cost(teams);
      if (c < best - 1e-9) { best = c; improved = true; }
      else [teams[a][i], teams[b][j]] = [teams[b][j], teams[a][i]]; // desfaz
    }
    if (!improved) break;
  }

  // completos primeiro, incompleto por último; jogadores do melhor para o menos experiente
  return teams
    .sort((a, b) => b.length - a.length)
    .map((t) => t.slice().sort((x, y) => y.level - x.level || x.name.localeCompare(y.name)));
}

/** Sorteio puramente aleatório: embaralha e divide, sem olhar o nível. */
function drawRandom(players, k) {
  const shuffled = shuffle(players);
  const teams = [];
  let i = 0;
  for (const size of teamSizes(players.length, k)) {
    teams.push(shuffled.slice(i, i + size).sort((a, b) => a.name.localeCompare(b.name)));
    i += size;
  }
  return teams;
}

/* ---------- Renderização ---------- */
function renderPlayers() {
  const list = $("#player-list");
  list.innerHTML = "";
  state.players.forEach((p) => {
    const li = document.createElement("li");
    li.className = "player" + (p.present ? "" : " absent");
    li.innerHTML = `
      <input type="checkbox" class="check" ${p.present ? "checked" : ""} title="Presente hoje" />
      <span class="name" title="${escapeHtml(p.name)}">${escapeHtml(p.name)}</span>
      <div class="stars"></div>
      <button type="button" class="remove" title="Remover">×</button>`;
    li.querySelector(".check").addEventListener("change", (e) => {
      p.present = e.target.checked;
      commit();
    });
    starsWidget(li.querySelector(".stars"), p.level, (lvl) => { p.level = lvl; commit(); }, true);
    li.querySelector(".remove").addEventListener("click", () => {
      state.players = state.players.filter((x) => x.id !== p.id);
      commit();
    });
    list.appendChild(li);
  });

  const present = state.players.filter((p) => p.present).length;
  $("#counter").textContent = `${present} presentes de ${state.players.length}`;
  $("#empty-list").classList.toggle("hidden", state.players.length > 0);
}

function renderMode() {
  document.body.classList.toggle("no-levels", !state.useLevels);
  $("#levels-toggle").checked = state.useLevels;
  $("#toggle-desc").textContent = state.useLevels
    ? "Usa as estrelas para equilibrar os times"
    : "Desligado: sorteio 100% aleatório";
  $("#subtitle").textContent = state.useLevels
    ? "Times equilibrados pelo nível dos jogadores"
    : "Sorteio aleatório de times";
}

function renderConfig() {
  document.querySelectorAll("#team-size button").forEach((b) =>
    b.classList.toggle("active", Number(b.dataset.size) === state.teamSize));

  const n = state.players.filter((p) => p.present).length;
  const k = state.teamSize;
  const preview = $("#preview");
  if (n <= k) {
    preview.innerHTML = `<strong>${n}</strong> presente${n === 1 ? "" : "s"}. São necessários pelo menos <strong>${k + 1}</strong> para formar 2 times.`;
    return;
  }
  const full = Math.floor(n / k), rem = n % k;
  let txt = `<strong>${n}</strong> jogadores → <strong>${full}</strong> time${full > 1 ? "s" : ""} de ${k}`;
  if (rem) txt += ` + <strong>1</strong> time de ${rem}`;
  preview.innerHTML = txt;
}

function renderTeams(teams) {
  const card = $("#result-card");
  const wrap = $("#teams");
  wrap.innerHTML = "";
  const k = state.teamSize;

  teams.forEach((team, i) => {
    const sum = team.reduce((s, p) => s + p.level, 0);
    const a = avg(team);
    const color = TEAM_COLORS[i % TEAM_COLORS.length];
    const div = document.createElement("div");
    div.className = "team";
    div.style.setProperty("--c", color);
    div.style.animationDelay = `${i * 60}ms`;
    div.innerHTML = `
      <div class="team-head">
        <span class="team-name">Time ${i + 1}${team.length < k ? '<span class="badge">incompleto</span>' : ""}</span>
        <span class="pill">${team.length} jog.</span>
      </div>
      <ul class="team-players">
        ${team.map((p) => `<li><span>${escapeHtml(p.name)}</span>${staticStars(p.level)}</li>`).join("")}
      </ul>
      <div class="strength">
        <div class="strength-row"><span>Força: <strong>${sum}</strong> pts</span><span>Média: <strong>${fmt(a)}</strong></span></div>
        <div class="bar"><div style="width:${(a / 5) * 100}%"></div></div>
      </div>`;
    wrap.appendChild(div);
  });

  const avgs = teams.map(avg);
  const diff = Math.max(...avgs) - Math.min(...avgs);
  const pill = $("#balance-pill");
  pill.classList.toggle("good", diff <= 0.35);
  pill.classList.toggle("ok", diff > 0.35);
  pill.textContent = diff <= 0.35
    ? `⚖️ Muito equilibrado (Δ ${fmt(diff)})`
    : `⚖️ Diferença de média: ${fmt(diff)}`;

  card.classList.remove("hidden");
}

function commit() {
  save();
  renderMode();
  renderPlayers();
  renderConfig();
}

/* ---------- Ações ---------- */
function doDraw() {
  const err = $("#draw-error");
  const present = state.players.filter((p) => p.present);
  if (present.length <= state.teamSize) {
    err.textContent = `Marque pelo menos ${state.teamSize + 1} jogadores presentes para sortear.`;
    return;
  }
  err.textContent = "";
  state.lastTeams = state.useLevels
    ? drawTeams(present, state.teamSize)
    : drawRandom(present, state.teamSize);
  renderTeams(state.lastTeams);
  if (window.innerWidth <= 860) $("#result-card").scrollIntoView({ behavior: "smooth", block: "start" });
}

function shareText(teams) {
  const lines = ["🏐 *Times do vôlei*", ""];
  teams.forEach((t, i) => {
    lines.push(state.useLevels ? `*Time ${i + 1}* (média ${fmt(avg(t))})` : `*Time ${i + 1}*`);
    t.forEach((p) => lines.push(`• ${p.name}`));
    lines.push("");
  });
  return lines.join("\n").trim();
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (_) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

async function doShare() {
  if (!state.lastTeams) return;
  const text = shareText(state.lastTeams);
  const isMobile = matchMedia("(pointer: coarse)").matches;
  if (isMobile && navigator.share) {
    try { await navigator.share({ text }); return; } catch (_) { /* cancelado → copia */ }
  }
  toast((await copyText(text)) ? "✅ Times copiados! Cole no WhatsApp." : "Não foi possível copiar 😕");
}

/* ---------- Inicialização ---------- */
function init() {
  load();

  // estrelas do formulário
  const levelInput = $("#level-input");
  const setFormLevel = (v) => {
    levelInput.dataset.value = v;
    starsWidget(levelInput, v, setFormLevel);
  };
  setFormLevel(DEFAULT_LEVEL);

  $("#add-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $("#name-input");
    const name = input.value;
    if (!name.trim()) return input.focus();
    if (!addPlayer(name, Number(levelInput.dataset.value))) {
      toast("Esse jogador já está na lista");
      return;
    }
    input.value = "";
    input.focus();
    commit();
  });

  $("#bulk-add").addEventListener("click", () => {
    const ta = $("#bulk-input");
    let added = 0, skipped = 0;
    ta.value.split(/\r?\n/).forEach((line) => {
      const p = parseLine(line);
      if (!p) return;
      addPlayer(p.name, p.level) ? added++ : skipped++;
    });
    if (!added && !skipped) return toast("Cole pelo menos um nome");
    ta.value = "";
    commit();
    toast(`${added} adicionado${added === 1 ? "" : "s"}${skipped ? ` · ${skipped} repetido${skipped === 1 ? "" : "s"}` : ""}`);
    if (added) $("#bulk").open = false;
  });

  $("#check-all").addEventListener("click", () => { state.players.forEach((p) => (p.present = true)); commit(); });
  $("#uncheck-all").addEventListener("click", () => { state.players.forEach((p) => (p.present = false)); commit(); });
  $("#clear-all").addEventListener("click", () => {
    if (!state.players.length) return;
    if (!confirm("Remover todos os jogadores da lista?")) return;
    state.players = [];
    state.lastTeams = null;
    $("#result-card").classList.add("hidden");
    commit();
  });

  document.querySelectorAll("#team-size button").forEach((b) =>
    b.addEventListener("click", () => {
      state.teamSize = Number(b.dataset.size);
      $("#draw-error").textContent = "";
      commit();
    }));

  $("#levels-toggle").addEventListener("change", (e) => {
    state.useLevels = e.target.checked;
    state.lastTeams = null; // resultado anterior foi feito no outro modo
    $("#result-card").classList.add("hidden");
    commit();
  });

  $("#draw-btn").addEventListener("click", doDraw);
  $("#redraw-btn").addEventListener("click", doDraw);
  $("#share-btn").addEventListener("click", doShare);

  commit();
}

init();
