import { AudioAnalyser } from "./audio/audioAnalyser.js?v=band-separation-v1";
import { AudioSelector } from "./audio/audioSelector.js?v=fast-audio-v1";
import { SettingsMenu } from "./ui/settingsMenu.js?v=city-v2";
import { visualizers } from "./visualizers/catalog.js?v=links-v1";

const $ = (id) => document.getElementById(id);
const initial = $("initialDeviceSelect");
const settings = $("settingsDeviceSelect");
const selector = new AudioSelector([initial, settings]);
const analyser = new AudioAnalyser();
const menu = new SettingsMenu((values) => analyser.setSettings(values));
const mount = $("visualizerMount");
const picker = $("visualizerScreen");
const tiles = $("visualizerTiles");
const pickerStatus = $("visualizerStatus");
const back = $("pickerBack");
const copyLink = $("copyLink");
const shareLink = $("shareLink");
const appTitle = document.title;
const requestedId = new URLSearchParams(location.search).get("v");
let linkedVisualizer = visualizers.find((entry) => entry.id === requestedId);
if (linkedVisualizer) document.title = `${linkedVisualizer.name} · ${appTitle}`;
let renderer = null;
let active = null;
let selectionId = 0;

const permissionStep = $("permissionStep");
const permissionStatus = $("permissionStatus");
const retryPermissionButton = $("retryPermissionButton");
const deviceSelectionStep = $("deviceSelectionStep");

// Keep the temporary microphone stream open until SET is pressed. Besides
// preventing a second permission prompt, this helps some browsers retain
// device labels while the input picker is on screen.
let permissionStream = null;
let permissionRequestId = 0;
let permissionGranted = false;
let sourceChangeBusy = false;
let connectedDeviceId = null;

const fullscreenRoot = $("visualizerRoot");
const fullscreenButton = $("fullscreenButton");
function syncFullscreenButton() {
  const active = document.fullscreenElement === fullscreenRoot;
  fullscreenButton.classList.toggle("is-fullscreen", active);
  fullscreenButton.setAttribute("aria-pressed", String(active));
  const label = active ? "Exit fullscreen" : "Enter fullscreen";
  fullscreenButton.setAttribute("aria-label", label);
  fullscreenButton.title = label;
}
if (!document.fullscreenEnabled || !fullscreenRoot.requestFullscreen) {
  fullscreenButton.disabled = true;
  fullscreenButton.title = "Fullscreen is not supported in this browser";
}
fullscreenButton.addEventListener("click", async () => {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await fullscreenRoot.requestFullscreen();
    }
  } catch (error) {
    console.error("Could not toggle fullscreen:", error);
    fullscreenButton.title = `Fullscreen error: ${error.message}`;
  }
});
document.addEventListener("fullscreenchange", syncFullscreenButton);
syncFullscreenButton();

// Fade out the fullscreen and menu buttons after inactivity. User input,
// rather than the animation loop, resets this timer.
const CONTROLS_IDLE_MS = 3000;
const menuHotspot = $("menuHotspot");
const settingsPanel = $("settingsPanel");
let controlsHideTimer = 0;
function showControls() {
  window.clearTimeout(controlsHideTimer);
  menuHotspot.classList.remove("is-idle");
  menuHotspot.inert = false;
  controlsHideTimer = window.setTimeout(() => {
    if (settingsPanel.classList.contains("is-open")) return;
    menuHotspot.classList.add("is-idle");
    menuHotspot.inert = true;
  }, CONTROLS_IDLE_MS);
}
for (const eventName of ["pointermove", "pointerdown", "wheel", "keydown", "touchstart"]) {
  window.addEventListener(eventName, showControls, { passive: true });
}
menuHotspot.addEventListener("focusin", showControls);
document.addEventListener("fullscreenchange", showControls);
window.addEventListener("pageshow", showControls);
showControls();

let running = false;
let lastTime = 0;
let rafId = 0;

// Share only the catalog ID, even when opened with other parameters or a fragment.
function visualizerLink(entry) {
  const url = new URL("./", location.href);
  url.searchParams.set("v", entry.id);
  return url.href;
}

function syncVisualizerUrl() {
  document.title = active ? `${active.name} · ${appTitle}` : appTitle;
  const url = new URL(location.href);
  if (active) url.searchParams.set("v", active.id);
  else url.searchParams.delete("v");
  if (url.href === location.href) return;
  try {
    history.replaceState(history.state, "", url);
  } catch (error) {
    // Embedded browsers can restrict history changes. The copy button still works.
    console.warn("Could not update the visualizer URL:", error);
  }
}

let copyTimer;
copyLink.addEventListener("click", async () => {
  const entry = active;
  if (!entry) return;
  const href = visualizerLink(entry);
  try {
    await navigator.clipboard.writeText(href);
    if (active !== entry) return;
    shareLink.hidden = true;
    copyLink.textContent = "LINK COPIED";
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => { copyLink.textContent = "COPY LINK"; }, 2000);
  } catch {
    if (active !== entry) return;
    shareLink.value = href;
    shareLink.hidden = false;
    shareLink.focus();
    shareLink.select();
  }
});

for (const entry of visualizers) {
  const tile = document.createElement("a");
  tile.href = visualizerLink(entry);
  tile.className = "visualizer-tile";
  const image = document.createElement("img");
  image.src = entry.thumbnail;
  image.alt = "";
  const label = document.createElement("span");
  label.textContent = entry.name;
  tile.append(image, label);
  tile.addEventListener("click", (event) => {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    chooseVisualizer(entry);
  });
  tiles.append(tile);
}

function showPicker(message = "") {
  menu.setOpen(false);
  $("sourceScreen").classList.add("is-hidden");
  if (!active) syncVisualizerUrl();
  picker.classList.remove("is-hidden");
  pickerStatus.textContent = message;
  back.querySelector("span").textContent = active ? `Resume ${active.name}` : "Audio source";
  for (const [index, tile] of Array.from(tiles.children).entries()) {
    tile.setAttribute("aria-current", String(visualizers[index] === active));
  }
  (tiles.querySelector('[aria-current="true"]') || tiles.firstElementChild)?.focus();
}

function resumeVisualizer() {
  $("sourceScreen").classList.add("is-hidden");
  picker.classList.add("is-hidden");
  $("currentVisualizer").textContent = active.name;
  clearTimeout(copyTimer);
  copyLink.textContent = "COPY LINK";
  shareLink.hidden = true;
  syncVisualizerUrl();
  lastTime = 0;
  showControls();
  $("menuButton").focus({ preventScroll: true });
}

function releaseVisualizer() {
  try {
    renderer?.dispose();
  } finally {
    renderer = null;
    active = null;
    mount.replaceChildren();
  }
}

async function chooseVisualizer(entry) {
  // A slow import must not override a later choice or a return to the previous screen.
  const id = ++selectionId;
  if (entry === active) return resumeVisualizer();
  pickerStatus.textContent = `Loading ${entry.name}…`;
  try {
    const { createVisualizer } = await entry.load();
    if (id !== selectionId) return;
    releaseVisualizer();
    renderer = createVisualizer(mount);
    active = entry;
    resumeVisualizer();
  } catch (error) {
    if (id !== selectionId) return;
    console.error("Could not start visualizer:", error);
    if (!renderer) mount.replaceChildren();
    showPicker(`Could not start ${entry.name}. Check your connection and WebGL 2 support, or select another visualizer.`);
  }
}

$("changeVisualizer").addEventListener("click", () => showPicker());
back.addEventListener("click", () => {
  ++selectionId;
  if (active) return resumeVisualizer();
  picker.classList.add("is-hidden");
  $("sourceScreen").classList.remove("is-hidden");
  initial.focus();
});

function render(time) {
  if (!running) return;
  rafId = requestAnimationFrame(render);
  const dt = lastTime ? Math.min((time - lastTime) / 1000, 0.1) : 0;
  lastTime = time;
  let analysis;
  try {
    analysis = analyser.getAnalysis();
  } catch (error) {
    console.error("Audio analysis error:", error);
    return;
  }
  try {
    menu.updateMonitoring(analysis, Boolean(analyser.ctx));
  } catch (error) {
    console.error("Input meter update error:", error);
  }
  if (!renderer || !picker.classList.contains("is-hidden")) return;
  try {
    renderer.update(analysis, dt);
  } catch (error) {
    console.error("Visualizer render error:", error);
    const name = active.name;
    releaseVisualizer();
    showPicker(`${name} stopped. Try again or select another visualizer.`);
  }
}

function status(message) {
  $("sourceStatus").textContent = message;
  $("settingsStatus").textContent = message;
}

function sourceError(error) {
  if (["OverconstrainedError", "NotFoundError", "DevicesNotFoundError"].includes(error?.name)) {
    return "The selected microphone was not found. Check that it is connected.";
  }
  if (["NotAllowedError", "PermissionDeniedError", "SecurityError"].includes(error?.name)) {
    return "Microphone access was denied or blocked. Allow access in your browser's site settings, then try again.";
  }
  if (["NotReadableError", "TrackStartError"].includes(error?.name)) {
    return "The microphone could not be opened. Check whether another app is using it.";
  }
  if (error?.name === "AbortError") {
    return "The microphone could not be started. Please try again.";
  }
  return error?.message || String(error);
}

async function requestMicrophonePermission() {
  if (!navigator.mediaDevices?.getUserMedia || !navigator.mediaDevices?.enumerateDevices) {
    permissionStatus.textContent = "Microphone access requires HTTPS or localhost and a supported browser.";
    retryPermissionButton.hidden = true;
    return;
  }

  const requestId = ++permissionRequestId;
  permissionGranted = false;
  permissionStep.hidden = false;
  deviceSelectionStep.hidden = true;
  permissionStatus.textContent = "Please allow microphone access in your browser's permission prompt.";
  retryPermissionButton.hidden = true;

  // Some browsers require a user gesture or suppress automatic prompts.
  // Show a manual fallback if no answer arrives; it can make a new request.
  const fallbackTimer = window.setTimeout(() => {
    if (requestId === permissionRequestId && !permissionGranted) {
      retryPermissionButton.hidden = false;
      retryPermissionButton.textContent = "ALLOW MICROPHONE";
    }
  }, 5000);

  let stream;
  try {
    // Request permission BEFORE enumerateDevices(), with no deviceId filter.
    stream = await selector.open();
    if (requestId !== permissionRequestId) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    permissionStream?.getTracks().forEach((track) => track.stop());
    permissionStream = stream;

    // Enumerate while a permitted audio track is actively open, so the
    // browser can reveal the available physical devices and their labels.
    permissionStatus.textContent = "Loading available audio inputs…";
    const devices = await selector.refresh();
    if (requestId !== permissionRequestId) return;
    if (!devices.length) {
      throw new Error("No audio input devices are available.");
    }

    selector.syncToStream(stream);
    permissionGranted = true;
    permissionStep.hidden = true;
    deviceSelectionStep.hidden = false;
    $("setSourceButton").disabled = false;
    status(linkedVisualizer
      ? `Press SET to start ${linkedVisualizer.name}.`
      : "Choose an input device and press SET.");
  } catch (error) {
    if (requestId !== permissionRequestId) return;
    if (permissionStream) {
      permissionStream.getTracks().forEach((track) => track.stop());
      permissionStream = null;
    } else {
      stream?.getTracks().forEach((track) => track.stop());
    }
    permissionStatus.textContent = sourceError(error);
    retryPermissionButton.textContent = "TRY AGAIN";
    retryPermissionButton.hidden = false;
  } finally {
    window.clearTimeout(fallbackTimer);
  }
}

// Switch only after the chosen stream and audio graph are ready. An error
// leaves the previous source running and the settings unchanged.
async function selectStream(deviceId) {
  if (sourceChangeBusy) return null;
  sourceChangeBusy = true;
  $("setSourceButton").disabled = true;
  $("applySourceButton").disabled = true;

  let stream;
  try {
    const preview = permissionStream;
    const previewId = preview?.getAudioTracks()[0]?.getSettings?.().deviceId;
    const previewActive = preview?.getAudioTracks().some((track) => track.readyState === "live");
    const canReusePreview = previewActive && (
      !deviceId || deviceId === "default" || deviceId === previewId
    );
    stream = canReusePreview ? preview : await selector.open(deviceId);
    try {
      await analyser.useStream(stream);
    } catch (error) {
      stream.getTracks().forEach((track) => track.stop());
      if (permissionStream === stream) permissionStream = null;
      throw error;
    }

    if (permissionStream && permissionStream !== stream) {
      permissionStream.getTracks().forEach((track) => track.stop());
    }
    permissionStream = null;
    menu.resetMonitoring();

    try {
      await selector.refresh();
    } catch (error) {
      console.warn("Could not refresh audio inputs:", error);
    }
    const name = selector.syncToStream(stream, deviceId);
    connectedDeviceId = initial.value;
    if (!running) {
      running = true;
      rafId = requestAnimationFrame(render);
    }
    return name;
  } finally {
    sourceChangeBusy = false;
    $("setSourceButton").disabled = !permissionGranted;
    $("applySourceButton").disabled = false;
  }
}

retryPermissionButton.addEventListener("click", requestMicrophonePermission);
$("setSourceButton").addEventListener("click", async () => {
  if (sourceChangeBusy || !permissionGranted) return;
  const deviceId = initial.value;
  status("Connecting to microphone…");
  try {
    const track = analyser.stream?.getAudioTracks()[0];
    const reuse = track?.readyState === "live" && connectedDeviceId === deviceId;
    const name = reuse ? selector.syncToStream(analyser.stream, deviceId) : await selectStream(deviceId);
    if (linkedVisualizer) {
      // Keep the source screen visible while loading, without flashing the picker.
      $("setSourceButton").disabled = true;
      status(`Loading ${linkedVisualizer.name}…`);
      await chooseVisualizer(linkedVisualizer);
      linkedVisualizer = null;
      $("setSourceButton").disabled = false;
    } else {
      showPicker();
    }
    status(`Connected: ${name}`);
  } catch (error) {
    status(`Connection failed: ${sourceError(error)}`);
  }
});
$("applySourceButton").addEventListener("click", async () => {
  if (sourceChangeBusy || !permissionGranted) return;
  const deviceId = settings.value;
  status("Switching audio input…");
  try {
    const name = await selectStream(deviceId);
    status(`Connected: ${name}`);
  } catch (error) {
    if (analyser.stream) selector.syncToStream(analyser.stream);
    status(`Switch failed: ${sourceError(error)} (Previous input remains active.)`);
  }
});

navigator.mediaDevices?.addEventListener?.("devicechange", () => {
  if (permissionGranted) selector.refresh().catch((error) => {
    console.warn("Could not update the input device list:", error);
  });
});
window.addEventListener("pagehide", () => {
  // An outstanding permission request is invalidated when the page closes.
  ++permissionRequestId;
  running = false;
  cancelAnimationFrame(rafId);
  permissionStream?.getTracks().forEach((track) => track.stop());
  permissionStream = null;
  ++selectionId;
  releaseVisualizer();
  analyser.stop();
}, { once: true });

// Automatically show the browser's microphone permission prompt on load.
// Browsers that require a click can use the fallback ALLOW MICROPHONE button.
requestMicrophonePermission();
