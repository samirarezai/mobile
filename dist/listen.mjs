import { feature, frameSize, hop, rate, referenceFeatures, similarity } from "./match.mjs";

const sample = document.querySelector("#sample");
const file = document.querySelector("#file");
const name = document.querySelector("#name");
const preview = document.querySelector("#preview");
const start = document.querySelector("#start");
const status = document.querySelector("#status");
const test = document.querySelector("#test");
const input = document.querySelector("#input");
const level = document.querySelector("#level");
const result = document.querySelector("#result");
const replay = document.querySelector("#replay");
let lastLabel;
let objectUrl;
let session;

function say(label) {
  if (!window.speechSynthesis) return;
  const speech = new SpeechSynthesisUtterance(label);
  speech.onerror = event => {
    if (event.error !== "canceled" && event.error !== "interrupted") {
      status.textContent = "Speech could not play. Tap Say the name again to retry.";
    }
  };
  speechSynthesis.speak(speech);
}

function showMatch(label, source) {
  lastLabel = label;
  result.textContent = `${source}: ${label}`;
  result.hidden = false;
  replay.hidden = !window.speechSynthesis;
}

replay.addEventListener("click", () => say(lastLabel));

function selectSound() {
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  const customFile = file.files[0];
  objectUrl = customFile ? URL.createObjectURL(customFile) : null;
  preview.src = objectUrl || `sounds/${sample.value.toLowerCase()}.wav`;
}

sample.addEventListener("change", () => {
  file.value = "";
  name.value = sample.value;
  selectSound();
});
file.addEventListener("change", selectSound);
selectSound();

function stop() {
  if (!session) return;
  const { context, stream, capture } = session;
  session = null;
  if (capture) {
    capture.port.onmessage = null;
    capture.disconnect();
  }
  stream?.getTracks().forEach(track => track.stop());
  if (context.state !== "closed") void context.close();
  window.speechSynthesis?.cancel();
  for (const field of [sample, file, name]) field.disabled = false;
  start.textContent = "Start listening";
  input.hidden = true;
  test.disabled = false;
}

async function loadClip(context) {
  const response = await fetch(preview.src);
  if (!response.ok) throw new Error("The reference sound could not be loaded.");
  const decoded = await context.decodeAudioData(await response.arrayBuffer());
  if (decoded.duration > 5) throw new Error("Choose a clip no longer than five seconds.");
  const mono = new Float32Array(decoded.length);
  for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
    decoded.getChannelData(channel).forEach((value, i) => mono[i] += value / decoded.numberOfChannels);
  }
  return mono;
}

function detector(reference) {
  const recent = [];
  return samples => {
    recent.push(feature(samples));
    if (recent.length > reference.length) recent.shift();
    return recent.length === reference.length && similarity(reference, recent) >= 0.75;
  };
}

test.addEventListener("click", async () => {
  const label = name.value.trim();
  if (!label) {
    status.textContent = "Enter a name to say.";
    return;
  }
  start.disabled = test.disabled = true;
  for (const field of [sample, file, name]) field.disabled = true;
  let context;
  try {
    context = new AudioContext({ sampleRate: rate });
    const samples = await loadClip(context);
    const match = detector(referenceFeatures(samples));
    for (let i = 0; i + frameSize <= samples.length; i += hop) {
      if (match(samples.subarray(i, i + frameSize))) {
        showMatch(label, "Test match");
        status.textContent = "The test used the selected file. Tap Start listening to try the microphone.";
        return;
      }
    }
    status.textContent = "No match in the selected clip.";
  } catch (error) {
    status.textContent = error.message;
  } finally {
    if (context) await context.close();
    start.disabled = test.disabled = false;
    for (const field of [sample, file, name]) field.disabled = false;
  }
});

start.addEventListener("click", async () => {
  if (session) {
    stop();
    status.textContent = "Listening stopped.";
    return;
  }
  const label = name.value.trim();
  if (!label) {
    status.textContent = "Enter a name to say.";
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    status.textContent = "Open this page over HTTPS to use the microphone.";
    return;
  }
  start.disabled = test.disabled = true;
  result.hidden = replay.hidden = true;
  for (const field of [sample, file, name]) field.disabled = true;
  try {
    preview.pause();
    const context = new AudioContext({ sampleRate: rate });
    const pending = { context };
    session = pending;
    await context.resume();
    const reference = referenceFeatures(await loadClip(context));
    await context.audioWorklet.addModule("./capture.mjs");
    status.textContent = "Allow microphone access when prompted.";
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false } });
    if (session !== pending) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    session.stream = stream;
    const capture = new AudioWorkletNode(context, "capture");
    session.capture = capture;
    const mute = context.createGain();
    mute.gain.value = 0;
    context.createMediaStreamSource(stream).connect(capture).connect(mute).connect(context.destination);
    const frame = new Float32Array(frameSize);
    const match = detector(reference);
    let previous;
    let lastSpoken = -Infinity;
    let lastMeterUpdate = -Infinity;
    capture.port.onmessage = ({ data }) => {
      const now = performance.now();
      if (now - lastMeterUpdate > 100) {
        const rms = Math.sqrt(data.reduce((sum, value) => sum + value * value, 0) / data.length);
        level.value = Math.min(1, rms * 8);
        lastMeterUpdate = now;
      }
      for (let offset = 0; offset < data.length; offset += hop) {
        const current = data.subarray(offset, offset + hop);
        if (previous) {
          frame.set(previous);
          frame.set(current, hop);
          if (match(frame) && now - lastSpoken > 2000) {
            lastSpoken = now;
            showMatch(label, "Heard");
            say(label);
          }
        }
        previous = current;
      }
    };
    input.hidden = false;
    level.value = 0;
    start.textContent = "Stop listening";
    status.textContent = "Listening. Play the reference near your phone.";
  } catch (error) {
    stop();
    test.disabled = false;
    for (const field of [sample, file, name]) field.disabled = false;
    status.textContent = error.name === "NotAllowedError" ? "Microphone permission was denied." : error.message;
  } finally {
    start.disabled = false;
  }
});
window.addEventListener("pagehide", stop);
