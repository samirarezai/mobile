const start = document.querySelector("#start");
const result = document.querySelector("#result");
const replay = document.querySelector("#replay");
const status = document.querySelector("#status");
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const words = new Map([
  ["hello", "Hello"],
  ["ready", "Ready"],
  ["goodbye", "Goodbye"],
  ["good bye", "Goodbye"],
  ["doorbell", "Doorbell"],
  ["door bell", "Doorbell"],
  ["cat", "Cat"],
  ["meow", "Cat"],
]);

let active;
let spokenResult;

function say(text) {
  if (!window.speechSynthesis) return;
  window.speechSynthesis.cancel();
  const speech = new SpeechSynthesisUtterance(text);
  speech.lang = "en-US";
  window.speechSynthesis.speak(speech);
}

function show(text) {
  spokenResult = text;
  result.textContent = text;
  result.hidden = false;
  replay.hidden = !window.speechSynthesis;
}

replay.addEventListener("click", () => say(spokenResult));

if (!Recognition) {
  start.disabled = true;
  status.textContent = "Speech recognition is unavailable here. Try Chrome on Android or Safari on iPhone.";
}

start.addEventListener("click", () => {
  if (active) {
    active.stop();
    return;
  }

  window.speechSynthesis?.cancel();
  result.hidden = replay.hidden = true;
  spokenResult = undefined;
  const recognition = new Recognition();
  active = recognition;
  recognition.lang = "en-US";
  recognition.interimResults = false;
  recognition.continuous = false;
  let failed = false;

  recognition.onstart = () => {
    start.textContent = "Stop listening";
    status.textContent = "Listening. Say one word.";
  };

  recognition.onresult = event => {
    const transcript = event.results[event.resultIndex][0].transcript.trim();
    const word = transcript.toLowerCase().replace(/[.!?,]+$/, "").trim();
    show(words.get(word) ?? "Not found");
    status.textContent = `You said: ${transcript}`;
  };

  recognition.onnomatch = () => show("Not found");
  recognition.onerror = event => {
    if (event.error === "no-speech") {
      show("Not found");
      status.textContent = "No speech was picked up. Tap Start listening to try again.";
      return;
    }
    failed = true;
    const messages = {
      "not-allowed": "Microphone or speech recognition permission was denied.",
      "service-not-allowed": "Speech recognition is unavailable in this browser.",
      "audio-capture": "The browser could not access a microphone.",
      network: "The speech recognition service could not connect. Check your internet connection.",
      aborted: "Listening stopped.",
    };
    status.textContent = messages[event.error] || "Speech recognition could not complete.";
  };

  recognition.onend = () => {
    if (active !== recognition) return;
    active = undefined;
    start.textContent = "Start listening";
    if (!failed) {
      if (!spokenResult) {
        show("Not found");
        status.textContent = "Tap Start listening to try again.";
      }
      say(spokenResult);
    }
  };

  try {
    status.textContent = "Starting microphone…";
    recognition.start();
  } catch {
    active = undefined;
    status.textContent = "Speech recognition could not start.";
  }
});

window.addEventListener("pagehide", () => {
  const recognition = active;
  active = undefined;
  if (recognition) {
    recognition.abort();
    start.textContent = "Start listening";
    status.textContent = "Listening stopped.";
  }
  window.speechSynthesis?.cancel();
});
