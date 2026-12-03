"use strict";

const bpmField = document.querySelector("#bpm");
const bpmUnit = document.querySelector("#bpm-unit");
const tempoTerm = document.querySelector("#tempo-term");
const tempoReference = document.querySelector("#tempo-reference");
const tempoControl = document.querySelector("#tempo");
const volumeControl = document.querySelector("#volume");
const meterButtons = document.querySelectorAll("[data-meter]");
const accentButton = document.querySelector("#accent");
const playButton = document.querySelector("#play");
const playLabel = document.querySelector("#play-label");
const tapButton = document.querySelector("#tap");
const message = document.querySelector("#message");
const beatDisplay = document.querySelector("#beats");
const dial = document.querySelector("#dial-ticks");

const minBpm = Number(tempoControl.min);
const maxBpm = Number(tempoControl.max);
let bpm = Number(tempoControl.value);
let meter = 4;
let accentEnabled = true;
let visibleBeat = -1;

// These markings use approximate ranges. A shared endpoint uses the faster label.
const tempoMarkings = [
  { from: 201, term: "Prestissimo", range: "> 200 BPM" },
  { from: 168, term: "Presto", range: "168–200 BPM" },
  { from: 120, term: "Allegro", range: "120–168 BPM" },
  { from: 108, term: "Moderato", range: "108–120 BPM" },
  { from: 76, term: "Andante", range: "76–108 BPM" },
  { from: 66, term: "Adagio", range: "66–76 BPM" },
  { from: 60, term: "Larghetto", range: "60–66 BPM" },
  { from: 40, term: "Largo", range: "40–60 BPM" },
  { from: 24, term: "Grave", range: "24–40 BPM" },
];

const tickCount = 41;
const ticks = Array.from({ length: tickCount }, (_, index) => {
  const tick = document.createElement("span");
  tick.className = index % 5 === 0 ? "tick major" : "tick";
  tick.style.setProperty("--angle", `${-132 + index * 264 / (tickCount - 1)}deg`);
  return tick;
});
dial.append(...ticks);

let audio;
let masterGain;
let timer;
let frame;
let requested = false;
let playbackVersion = 0;
let nextBeat = 0;
let nextTime = 0;
let lastScheduledTime = 0;
const oscillators = new Set();
const beatEvents = [];

function setTempo(value) {
  const newBpm = Number.isFinite(value)
    ? Math.min(maxBpm, Math.max(minBpm, Math.round(value)))
    : bpm;
  if (newBpm !== bpm && timer !== undefined) {
    nextTime = Math.max(audio.currentTime + 0.012, lastScheduledTime + 60 / newBpm);
  }
  bpm = newBpm;
  bpmField.value = String(bpm);
  tempoControl.value = String(bpm);
  const marking = tempoMarkings.find(({ from }) => bpm >= from);
  tempoTerm.textContent = marking.term;
  tempoReference.textContent = marking.range;
  const fraction = (bpm - minBpm) / (maxBpm - minBpm);
  tempoControl.style.setProperty("--fill", `${fraction * 100}%`);
  const activeTick = Math.round(fraction * (ticks.length - 1));
  ticks.forEach((tick, index) => {
    tick.classList.toggle("filled", index <= activeTick);
    tick.classList.toggle("current", index === activeTick);
  });
}

function updateVolume() {
  const volume = Number(volumeControl.value) / 100;
  volumeControl.style.setProperty("--fill", `${volume * 100}%`);
  if (masterGain) masterGain.gain.setTargetAtTime(volume ** 2, audio.currentTime, 0.02);
}

function drawBeats() {
  const beats = Array.from({ length: meter }, (_, index) => {
    const marker = document.createElement("span");
    marker.classList.add("beat");
    marker.classList.toggle("accent", accentEnabled && index === 0);
    marker.classList.toggle("active", index === visibleBeat);
    return marker;
  });
  beatDisplay.replaceChildren(...beats);
}

function showBeat(index) {
  beatDisplay.children[visibleBeat]?.classList.remove("active");
  visibleBeat = index;
  beatDisplay.children[visibleBeat]?.classList.add("active");
}

function queueClick(time, index) {
  const strong = accentEnabled && index === 0;
  const oscillator = audio.createOscillator();
  const envelope = audio.createGain();
  oscillator.type = "triangle";
  oscillator.frequency.setValueAtTime(strong ? 1500 : 920, time);
  oscillator.frequency.exponentialRampToValueAtTime(strong ? 960 : 580, time + 0.035);
  envelope.gain.setValueAtTime(0.001, time);
  envelope.gain.exponentialRampToValueAtTime(strong ? 0.45 : 0.27, time + 0.003);
  envelope.gain.exponentialRampToValueAtTime(0.001, time + 0.055);
  oscillator.connect(envelope);
  envelope.connect(masterGain);
  oscillators.add(oscillator);
  oscillator.onended = () => {
    oscillators.delete(oscillator);
    oscillator.disconnect();
    envelope.disconnect();
  };
  oscillator.start(time);
  oscillator.stop(time + 0.056);
  beatEvents.push({ time, index, meter, oscillator });
}

function schedule() {
  const now = audio.currentTime;
  const interval = 60 / bpm;
  // After a delayed timer, advance past stale beats without playing them in a burst.
  if (nextTime < now - 0.025) {
    const skipped = Math.ceil((now - nextTime) / interval);
    nextTime += skipped * interval;
    nextBeat = (nextBeat + skipped) % meter;
  }
  while (nextTime < now + 0.1) {
    lastScheduledTime = Math.max(now + 0.004, nextTime);
    queueClick(lastScheduledTime, nextBeat);
    nextTime = lastScheduledTime + interval;
    nextBeat = (nextBeat + 1) % meter;
  }
}

function animate() {
  while (beatEvents[0]?.time <= audio.currentTime) {
    const event = beatEvents.shift();
    if (event.meter === meter) showBeat(event.index);
  }
  frame = requestAnimationFrame(animate);
}

function renderTransport() {
  playButton.classList.toggle("playing", requested);
  playLabel.textContent = requested ? "停止" : "开始";
}

function stop() {
  requested = false;
  playbackVersion += 1;
  clearInterval(timer);
  timer = undefined;
  cancelAnimationFrame(frame);
  oscillators.forEach(oscillator => oscillator.stop());
  oscillators.clear();
  beatEvents.length = 0;
  showBeat(-1);
  renderTransport();
}

async function togglePlayback() {
  if (requested) {
    stop();
    return;
  }
  requested = true;
  const version = ++playbackVersion;
  renderTransport();
  message.hidden = true;

  try {
    if (!audio) {
      const AudioEngine = window.AudioContext || window.webkitAudioContext;
      audio = new AudioEngine();
      masterGain = audio.createGain();
      masterGain.gain.value = (Number(volumeControl.value) / 100) ** 2;
      masterGain.connect(audio.destination);
    }
    if (audio.state !== "running") await audio.resume();
    if (version !== playbackVersion) return;

    nextBeat = 0;
    nextTime = audio.currentTime + 0.02;
    schedule();
    timer = setInterval(schedule, 25);
    frame = requestAnimationFrame(animate);
  } catch {
    if (version !== playbackVersion) return;
    stop();
    message.textContent = "无法启动音频，请重试或换用其他浏览器。";
    message.hidden = false;
  }
}

let tapTimes = [];
let resetTapTimer;

tapButton.addEventListener("click", () => {
  const now = performance.now();
  const gap = now - (tapTimes.at(-1) ?? -Infinity);
  if (gap < 150) return;
  if (gap > 2200) tapTimes = [];
  tapTimes.push(now);
  if (tapTimes.length > 5) tapTimes.shift();

  tapButton.textContent = tapTimes.length === 1 ? "再点一下" : "继续点击";
  if (tapTimes.length > 1) {
    const interval = (now - tapTimes[0]) / (tapTimes.length - 1);
    setTempo(60000 / interval);
  }
  clearTimeout(resetTapTimer);
  resetTapTimer = setTimeout(() => { tapButton.textContent = "点击测速"; }, 2200);
});

tempoControl.addEventListener("input", () => setTempo(tempoControl.valueAsNumber));
bpmField.addEventListener("change", () => setTempo(bpmField.valueAsNumber));
bpmField.addEventListener("keydown", event => {
  if (event.key === "Enter") bpmField.blur();
});
document.querySelector("#slower").addEventListener("click", () => setTempo(bpm - 1));
document.querySelector("#faster").addEventListener("click", () => setTempo(bpm + 1));
volumeControl.addEventListener("input", updateVolume);
playButton.addEventListener("click", togglePlayback);

meterButtons.forEach(button => {
  button.addEventListener("click", () => {
    const selected = Number(button.dataset.meter);
    if (selected === meter) return;
    meter = selected;
    bpmField.setAttribute("aria-label", meter === 6 ? "速度，每分钟八分音符数" : "速度，BPM");
    bpmUnit.textContent = meter === 6 ? "BPM · 八分音符" : "BPM";
    meterButtons.forEach(choice => choice.setAttribute("aria-pressed", String(choice === button)));
    nextBeat = 0;
    visibleBeat = -1;
    drawBeats();

    const queuedBeat = beatEvents.at(-1);
    // Replace a queued click at its original time so the new bar starts on time.
    if (queuedBeat && queuedBeat.time > audio.currentTime + 0.004) {
      queuedBeat.oscillator.stop();
      beatEvents.pop();
      nextTime = queuedBeat.time;
      schedule();
    }
  });
});

accentButton.addEventListener("click", () => {
  accentEnabled = !accentEnabled;
  accentButton.setAttribute("aria-checked", String(accentEnabled));
  drawBeats();
});

document.addEventListener("keydown", event => {
  if (event.code !== "Space" || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.target.closest("button, input, textarea, select, [contenteditable]")) return;
  event.preventDefault();
  togglePlayback();
});

setTempo(bpm);
updateVolume();
drawBeats();
