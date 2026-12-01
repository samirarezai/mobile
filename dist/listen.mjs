import { feature, frameSize, hop, rate, referenceFeatures, similarity } from "./match.mjs";

const sample = document.querySelector("#sample");
const file = document.querySelector("#file");
const name = document.querySelector("#name");
const preview = document.querySelector("#preview");
const start = document.querySelector("#start");
const status = document.querySelector("#status");
let objectUrl;
let session;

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
}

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
  if (!window.speechSynthesis) {
    status.textContent = "This browser does not support spoken results.";
    return;
  }
  start.disabled = true;
  for (const field of [sample, file, name]) field.disabled = true;
  try {
    preview.pause();
    const context = new AudioContext({ sampleRate: rate });
    const pending = { context };
    session = pending;
    await context.resume();
    const response = await fetch(preview.src);
    if (!response.ok) throw new Error("The reference sound could not be loaded.");
    const decoded = await context.decodeAudioData(await response.arrayBuffer());
    if (decoded.duration > 5) throw new Error("Choose a clip no longer than five seconds.");
    const mono = new Float32Array(decoded.length);
    for (let channel = 0; channel < decoded.numberOfChannels; channel++) {
      decoded.getChannelData(channel).forEach((value, i) => mono[i] += value / decoded.numberOfChannels);
    }
    const reference = referenceFeatures(mono);
    await context.audioWorklet.addModule("./capture.mjs");
    status.textContent = "Allow microphone access when prompted.";
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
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
    const recent = [];
    let previous;
    let lastSpoken = -Infinity;
    capture.port.onmessage = ({ data }) => {
      for (let offset = 0; offset < data.length; offset += hop) {
        const current = data.subarray(offset, offset + hop);
        if (previous) {
          frame.set(previous);
          frame.set(current, hop);
          recent.push(feature(frame));
          if (recent.length > reference.length) recent.shift();
          if (recent.length === reference.length && performance.now() - lastSpoken > 2000 &&
              similarity(reference, recent) >= 0.78) {
            lastSpoken = performance.now();
            recent.length = 0;
            status.textContent = `Heard: ${label}`;
            const speech = new SpeechSynthesisUtterance(label);
            speech.onerror = () => { status.textContent = `Heard ${label}. Speech playback was blocked.`; };
            speechSynthesis.speak(speech);
          }
        }
        previous = current;
      }
    };
    start.textContent = "Stop listening";
    status.textContent = "Listening. Play the reference near your phone.";
  } catch (error) {
    stop();
    for (const field of [sample, file, name]) field.disabled = false;
    status.textContent = error.name === "NotAllowedError" ? "Microphone permission was denied." : error.message;
  } finally {
    start.disabled = false;
  }
});
window.addEventListener("pagehide", stop);
