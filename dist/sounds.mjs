const start = document.querySelector("#start");
const result = document.querySelector("#result");
const replay = document.querySelector("#replay");
const status = document.querySelector("#status");
const mediaPipe = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-audio@1.2.3";
const model = "https://storage.googleapis.com/mediapipe-models/audio_classifier/yamnet/float32/1/yamnet.tflite";
const listenMs = 6000;
let classifier;
let session;
let lastResult;

function say(text) {
  if (!window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  const message = new SpeechSynthesisUtterance(text);
  message.lang = "en-US";
  window.speechSynthesis.speak(message);
}

replay.addEventListener("click", () => say(lastResult));

async function loadClassifier() {
  const { AudioClassifier, FilesetResolver } = await import(`${mediaPipe}/audio_bundle.mjs`);
  const files = await FilesetResolver.forAudioTasks(`${mediaPipe}/wasm`);
  return AudioClassifier.createFromOptions(files, {
    baseOptions: { modelAssetPath: model },
    maxResults: 5,
  });
}

export function matchSound(results) {
  let best;
  for (const { classifications } of results) {
    for (const { categoryName, score } of classifications[0]?.categories ?? []) {
      const label = { Doorbell: "Doorbell", "Ding-dong": "Doorbell", Cat: "Cat", Meow: "Cat" }[categoryName];
      if (label && score >= 0.35 && (!best || score > best.score)) best = { label, score };
    }
  }
  return best?.label;
}

function stop() {
  if (!session) return;
  const { context, stream, capture, timer } = session;
  session = undefined;
  clearTimeout(timer);
  if (capture) {
    capture.port.onmessage = null;
    capture.disconnect();
  }
  stream?.getTracks().forEach(track => track.stop());
  if (context.state !== "closed") void context.close();
  start.textContent = "Start listening";
}

function finish(label) {
  stop();
  lastResult = label;
  result.textContent = label;
  result.hidden = false;
  replay.hidden = !window.speechSynthesis;
  status.textContent = "Tap Start listening to try again.";
  say(label);
}

start.addEventListener("click", async () => {
  if (session) {
    finish("Not found");
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    status.textContent = "Open this page over HTTPS in your phone browser to use the microphone.";
    return;
  }
  start.disabled = true;
  result.hidden = replay.hidden = true;
  try {
    const context = new AudioContext({ sampleRate: 16000 });
    const pending = { context };
    session = pending;
    await context.resume();
    status.textContent = "Allow microphone access when prompted.";
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false },
    });
    if (session !== pending) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    pending.stream = stream;
    status.textContent = "Loading the sound detector…";
    classifier ??= await loadClassifier();
    await context.audioWorklet.addModule("./capture.mjs");
    if (session !== pending) return;

    const capture = new AudioWorkletNode(context, "capture");
    pending.capture = capture;
    const mute = context.createGain();
    mute.gain.value = 0;
    context.createMediaStreamSource(stream).connect(capture).connect(mute).connect(context.destination);
    const windowSize = Math.ceil(context.sampleRate);
    const samples = new Float32Array(windowSize);
    let offset = 0;
    capture.port.onmessage = ({ data }) => {
      for (const sample of data) {
        samples[offset++] = sample;
        if (offset < windowSize) continue;
        try {
          const label = matchSound(classifier.classify(samples, context.sampleRate));
          if (label) {
            finish(label);
            return;
          }
        } catch {
          stop();
          status.textContent = "The sound detector could not analyze the microphone.";
          return;
        }
        const overlap = Math.floor(windowSize / 2);
        samples.copyWithin(0, windowSize - overlap);
        offset = overlap;
      }
    };
    pending.timer = setTimeout(() => finish("Not found"), listenMs);
    start.textContent = "Stop listening";
    status.textContent = "Listening for six seconds. Ring the doorbell or let the phone hear the cat.";
  } catch (error) {
    stop();
    status.textContent = error.name === "NotAllowedError"
      ? "Microphone permission was denied."
      : "Could not start the sound detector. Check your internet connection and browser microphone access.";
  } finally {
    start.disabled = false;
  }
});

window.addEventListener("pagehide", stop);
