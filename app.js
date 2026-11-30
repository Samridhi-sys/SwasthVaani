/* SwasthVani - OPD Clinical Co-Pilot (React 18 UMD, no build step)
 * All AI calls go to our own server (/api/ai). The Groq key lives on the
 * server in GROQ_API_KEY, so nothing secret is ever shown or stored here.
 */

const h = React.createElement;
const { useState, useEffect, useRef } = React;

const KEY_NOT_SET_MSG =
  "AI key not set. Add GROQ_API_KEY to the server's .env file and restart to enable live analysis.";

// ------------------------------------------------------------------ API layer
async function ai(task, input) {
  let res;
  try {
    res = await fetch("/api/ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ task, input }),
    });
  } catch (e) {
    throw new Error("Cannot reach the SwasthVani server. Is it running?");
  }

  let data = {};
  try {
    data = await res.json();
  } catch (e) {
    /* non-JSON error page */
  }
  if (res.status === 503 && data.error === "key_not_set") throw new Error(KEY_NOT_SET_MSG);
  if (!res.ok) throw new Error(data.message || "Request failed (" + res.status + ")");
  return data.result;
}

// ------------------------------------------------------------ Tamil speech out
let _audio = null;
let _queue = [];

function stopSpeech() {
  _queue = [];
  if (_audio) {
    _audio.onended = null;
    _audio.onerror = null;
    _audio.pause();
    _audio = null;
  }
  if (window.speechSynthesis) speechSynthesis.cancel();
}

// Fallback when the browser has no Tamil voice: stream short chunks of TTS audio.
function playRemote(text, fail) {
  const parts = [];
  let chunk = "";
  text.split(/\s+/).forEach((word) => {
    if (chunk && (chunk + " " + word).length > 170) {
      parts.push(chunk);
      chunk = word;
    } else {
      chunk = chunk ? chunk + " " + word : word;
    }
  });
  if (chunk) parts.push(chunk);
  _queue = parts;

  const next = () => {
    const piece = _queue.shift();
    if (!piece) return;
    const url =
      "https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=ta&q=" + encodeURIComponent(piece);
    const audio = new Audio(url);
    _audio = audio;
    audio.onended = next;
    audio.onerror = () => {
      _queue = [];
      fail();
    };
    audio.play().catch(() => {
      _queue = [];
      fail();
    });
  };
  next();
}

function speak(text) {
  if (!text) return;
  stopSpeech();
  const synth = window.speechSynthesis;
  const findVoice = () => (synth ? synth.getVoices().find((v) => /^ta/i.test(v.lang)) : null);

  const native = (voice) => {
    if (!synth) return;
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = "ta-IN";
    utter.rate = 0.85;
    if (voice) utter.voice = voice;
    synth.speak(utter);
  };
  const fallback = () => playRemote(text, () => native(null));

  if (!synth) return fallback();
  const voice = findVoice();
  if (voice) return native(voice);
  if (synth.getVoices().length > 0) return fallback();

  // Voices load asynchronously in Chrome/Edge: wait briefly for them.
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    synth.onvoiceschanged = null;
    const later = findVoice();
    later ? native(later) : fallback();
  };
  synth.onvoiceschanged = finish;
  setTimeout(finish, 700);
}

// ---------------------------------------------------------------------- icons
const Icon = (d, size = 20) =>
  h(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 2,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": true,
    },
    h("path", { d })
  );

const ICONS = {
  mic: "M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z M19 10v2a7 7 0 0 1-14 0v-2 M12 19v3",
  spk: "M11 5 6 9H2v6h4l5 4V5Z M15.5 8.5a5 5 0 0 1 0 7 M19 5a10 10 0 0 1 0 14",
  reset: "M3 12a9 9 0 1 0 3-6.7L3 8 M3 3v5h5",
  key: "M21 2l-2 2m-7.6 7.6a5.5 5.5 0 1 1-7.8 7.8 5.5 5.5 0 0 1 7.8-7.8Zm0 0L15.5 7.5m0 0 3 3L22 7l-3-3m-3.5 3.5L19 4",
  print: "M6 9V2h12v7 M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2 M6 14h12v8H6z",
  alert: "M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z M12 9v4 M12 17h.01",
  check: "M20 6 9 17l-5-5",
  arrow: "M5 12h14 M13 6l6 6-6 6",
  bolt: "M13 2 3 14h9l-1 8 10-12h-9l1-8Z",
};

// ------------------------------------------------------------------- constants
const DEMOS = [
  ["❤️ Chest Pain", "Nenju erichal, idadhu kai vali, moochu muttuthu, oru naala aachu"],
  ["🤢 Gastroenteritis", "Moonu naala vayiru kalichal, thalai suthudhu, vaanthi um irukku"],
  ["🚻 UTI", "Neer kaduppu, adi vayiru vali, rendu naala aachu"],
];

const STEPS = [
  ["Patient Listen", "Tamil"],
  ["Doctor Consult & Rx", "English"],
  ["Dual OPD Slip", "Print & Audio"],
];

// ------------------------------------------------------------- small components
function Mic({ lang, val, set, noise, label }) {
  const [on, setOn] = useState(false);
  const recRef = useRef();
  const streamRef = useRef();

  const toggle = async () => {
    if (on) {
      recRef.current.stop();
      return;
    }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      return alert(
        "Browser speech recognition isn't supported here. Use Chrome/Edge, or click the box and use your Wispr Flow hotkey."
      );
    }
    try {
      streamRef.current = await navigator.mediaDevices.getUserMedia({
        audio: { noiseSuppression: noise, echoCancellation: noise, autoGainControl: noise },
      });
    } catch (e) {
      /* mic permission is handled by SpeechRecognition itself */
    }
    const rec = new SR();
    recRef.current = rec;
    rec.lang = lang;
    rec.onresult = (e) => set((val + " " + e.results[0][0].transcript).trim());
    rec.onend = () => {
      setOn(false);
      if (streamRef.current) streamRef.current.getTracks().forEach((t) => t.stop());
    };
    setOn(true);
    rec.start();
  };

  return h("button", { className: "pill", onClick: toggle }, Icon(ICONS.mic, 18), on ? "Listening… tap to stop" : label);
}

function Box({ val, set, lang, noise, badge, ph, auto, fref }) {
  const own = useRef();
  const ref = fref || own;
  useEffect(() => {
    if (auto && ref.current) ref.current.focus();
  }, []);

  return h(
    "div",
    { className: "space-y-3" },
    h(
      "div",
      { className: "flex flex-wrap gap-2 items-center" },
      h("span", { className: "badge b-teal" }, h("i", { className: "dot live" }), badge),
      h(Mic, { lang, val, set, noise, label: "Browser mic (" + lang + ")" })
    ),
    h("textarea", { ref, rows: 4, value: val, onChange: (e) => set(e.target.value), placeholder: ph })
  );
}

const Field = (label, cls, text) =>
  h(
    "div",
    { className: "space-y-1.5" },
    h("span", { className: "badge " + cls }, label),
    h("div", { className: "text-xl font-bold leading-snug" }, text)
  );

// ------------------------------------------------------------------------ App
function App() {
  const [ai_ok, setAiOk] = useState(null); // null = checking, true/false once known
  const [noise, setNoise] = useState(true);
  const [stage, setStage] = useState(0);
  const [patientText, setPatientText] = useState("");
  const [doctorText, setDoctorText] = useState("");
  const [tri, setTri] = useState(null);
  const [rx, setRx] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [copyLabel, setCopyLabel] = useState("Copy / Print OPD Slip");
  const [seq, setSeq] = useState(0);
  const [qa, setQa] = useState([]);
  const [customQ, setCustomQ] = useState("");
  const [reply, setReply] = useState("");
  const [qBusy, setQBusy] = useState("");
  const [qErr, setQErr] = useState("");
  const replyRef = useRef();

  // Ask the server whether an AI key is configured (never reveals the key).
  useEffect(() => {
    fetch("/api/status")
      .then((r) => r.json())
      .then((s) => setAiOk(Boolean(s.ai)))
      .catch(() => setAiOk(false));
  }, []);

  // ---- AI actions ----------------------------------------------------------
  const run = async (fn) => {
    setBusy(true);
    setErr("");
    try {
      await fn();
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
  };

  const analyze = () =>
    run(async () => {
      if (!patientText.trim()) throw new Error("Enter or dictate the patient's complaint first.");
      const t = await ai("triage", patientText);
      setTri({
        cc: t.chiefComplaint || "—",
        dur: t.duration || "Not stated",
        sym: t.associatedSymptoms || [],
        red: t.redFlags || [],
        q: (t.suggestedTamilQuestions || []).slice(0, 3),
      });
    });

  const generateRx = () =>
    run(async () => {
      if (!doctorText.trim()) throw new Error("Dictate the prescription first.");
      const r = await ai(
        "rx",
        "Patient complaint: " + (tri ? tri.cc : "not captured") + "\nDoctor dictation: " + doctorText
      );
      setRx({ e: r.englishRx || [], t: r.tamilPatientGuide || [] });
      setStage(2);
    });

  const reset = () => {
    stopSpeech();
    setPatientText("");
    setDoctorText("");
    setTri(null);
    setRx(null);
    setErr("");
    setQa([]);
    setCustomQ("");
    setReply("");
    setQErr("");
    setStage(0);
    setSeq(seq + 1);
    window.scrollTo(0, 0);
  };

  // ---- Two-way Q&A -----------------------------------------------------------
  const focusReply = () =>
    setTimeout(() => {
      if (replyRef.current) replyRef.current.focus();
    }, 150);

  const logQuestion = (q) => {
    speak(q.tamil);
    setQa((list) => {
      const last = list[list.length - 1];
      return last && !last.a && last.q.tamil === q.tamil ? list : [...list, { q, a: null }];
    });
    focusReply();
  };

  const runQ = async (label, fn) => {
    setQBusy(label);
    setQErr("");
    try {
      await fn();
    } catch (e) {
      setQErr(e.message);
    }
    setQBusy("");
  };

  const askCustom = () =>
    runQ("q", async () => {
      if (!customQ.trim()) throw new Error("Type or dictate a question first.");
      const r = await ai("question", customQ);
      const q = { english: r.english || customQ, tamil: r.tamil || "" };
      if (!q.tamil) throw new Error("No Tamil translation returned – please retry.");
      setCustomQ("");
      logQuestion(q);
    });

  const logReply = () =>
    runQ("r", async () => {
      const i = qa.length - 1;
      if (i < 0 || qa[i].a) throw new Error("Ask a question first.");
      if (!reply.trim()) throw new Error("Enter the patient's reply first.");
      const raw = reply.trim();

      const payload = {
        currentSummary: tri
          ? { chiefComplaint: tri.cc, duration: tri.dur, associatedSymptoms: tri.sym, redFlags: tri.red }
          : null,
        question: qa[i].q.english,
        patientReply: raw,
        history: qa.filter((x) => x.a).map((x) => ({ question: x.q.english, answer: x.a.en })),
      };
      const r = await ai("reply", JSON.stringify(payload));
      const u = r.updatedSummary || {};
      const en = r.clinicalEnglish || "—";

      setQa((list) => list.map((x, k) => (k === i ? { ...x, a: { raw, en } } : x)));
      setTri((t) => ({
        q: [],
        sym: [],
        red: [],
        ...(t || {}),
        cc: u.chiefComplaint || (t && t.cc) || "—",
        dur: u.duration || (t && t.dur) || "Not stated",
        sym: Array.isArray(u.associatedSymptoms) ? u.associatedSymptoms : (t && t.sym) || [],
        red: Array.isArray(u.redFlags) ? u.redFlags : (t && t.red) || [],
      }));
      setReply("");
    });

  // ---- Slip copy / print -----------------------------------------------------
  const slipText = rx
    ? "OPD PRESCRIPTION — SwasthVani\n" +
      "Chief complaint: " + (tri ? tri.cc + " (" + tri.dur + ")" : "—") + "\n" +
      (tri && tri.red.length ? "ALERT: " + tri.red.join("; ") + "\n" : "") +
      "\nRx:\n" +
      rx.e
        .map(
          (r, i) =>
            i + 1 + ". " + r.drugName + " " + r.dosage + " — " + r.frequency +
            (r.timing ? " — " + r.timing : "") +
            (r.duration ? " — " + r.duration : "") +
            (r.notes ? " (" + r.notes + ")" : "")
        )
        .join("\n") +
      "\n\nDoctors must verify all prescriptions before clinical use."
    : "";

  const copySlip = async () => {
    try {
      await navigator.clipboard.writeText(slipText);
      setCopyLabel("Copied ✓");
    } catch (e) {
      setCopyLabel("Opening print…");
    }
    setTimeout(() => {
      window.print();
      setCopyLabel("Copy / Print OPD Slip");
    }, 300);
  };

  // ---- Shared fragments --------------------------------------------------------
  const noKeyBanner =
    ai_ok === false &&
    h(
      "div",
      { className: "notice" },
      Icon(ICONS.key, 22),
      h("span", { className: "flex-1" }, KEY_NOT_SET_MSG)
    );

  const errBox = err && h("div", { className: "text-sm font-semibold", style: { color: "#B45309" } }, "⚠ " + err);

  const activeQ = qa.length && !qa[qa.length - 1].a ? qa[qa.length - 1] : null;

  // ---- Two-way Q&A card --------------------------------------------------------
  const qaCard = h(
    "div",
    { className: "card p-5 space-y-4" },
    h("div", { className: "text-xl font-extrabold" }, "Two-Way Clinical Q&A"),
    h(
      "div",
      { className: "space-y-2" },
      h("div", { className: "text-sm font-bold mut" }, "DOCTOR · CUSTOM QUESTION (ENGLISH / HINDI)"),
      h("textarea", {
        rows: 2,
        value: customQ,
        onChange: (e) => setCustomQ(e.target.value),
        placeholder: "Type or speak: e.g. Does the pain increase on lying down?",
      }),
      h(
        "div",
        { className: "flex flex-wrap gap-2 items-center" },
        h("span", { className: "badge b-teal" }, h("i", { className: "dot live" }), "Wispr Flow Ready • Click Box & Speak"),
        h(Mic, { lang: "en-IN", val: customQ, set: setCustomQ, noise, label: "Browser mic (en-IN)" })
      ),
      h(
        "button",
        { className: "btn w-full", disabled: qBusy === "q", onClick: askCustom },
        qBusy === "q" ? "Translating…" : [Icon(ICONS.spk, 20), "Translate & Speak to Patient"]
      )
    ),
    qa.length > 0 &&
      h(
        "div",
        { className: "space-y-3" },
        qa.map((x, i) =>
          h(
            "div",
            { key: i, className: "space-y-2" },
            h(
              "div",
              { className: "qbub" },
              h("span", { className: "badge b-teal" }, "Doctor Asked"),
              h("div", { className: "font-bold text-lg" }, x.q.english),
              h("div", { className: "text-lg" }, x.q.tamil),
              h("button", { className: "pill", onClick: () => speak(x.q.tamil) }, "🔊 Replay")
            ),
            x.a &&
              h(
                "div",
                { className: "abub" },
                h("span", { className: "badge b-slate" }, "Patient Replied"),
                h("div", { className: "text-lg" }, x.a.raw),
                h("div", { className: "font-bold text-lg" }, "→ " + x.a.en)
              )
          )
        )
      ),
    activeQ &&
      h(
        "div",
        { className: "space-y-2 pop" },
        h("div", { className: "text-sm font-bold mut" }, "PATIENT'S TAMIL REPLY (SPEAK VIA WISPR FLOW OR MIC)"),
        h(Box, {
          key: "rp" + qa.length,
          fref: replyRef,
          val: reply,
          set: setReply,
          lang: "ta-IN",
          noise,
          auto: 1,
          badge: "Wispr Flow Ready • Click Box & Speak Tamil/Tanglish",
          ph: "e.g. Aama doctor, saapitta apram dhaan athigama valikkuthu",
        }),
        h(
          "button",
          { className: "btn w-full", disabled: qBusy === "r", onClick: logReply },
          qBusy === "r" ? "Updating summary…" : [Icon(ICONS.bolt, 20), "Log Reply & Update Clinical Summary"]
        )
      ),
    qErr && h("div", { className: "text-sm font-semibold", style: { color: "#B45309" } }, "⚠ " + qErr)
  );

  // ---- Step bodies -------------------------------------------------------------
  let body;

  if (stage === 0) {
    body = h(
      "div",
      { className: "space-y-4", key: "a" + seq },
      noKeyBanner,
      h(
        "div",
        { className: "flex gap-2 overflow-x-auto pb-1 items-center" },
        h("span", { className: "mut text-sm font-semibold whitespace-nowrap" }, "Sample text:"),
        DEMOS.map((d) => h("button", { key: d[0], className: "pill", onClick: () => setPatientText(d[1]) }, d[0]))
      ),
      h(
        "div",
        { className: "card p-5 space-y-3" },
        h("div", { className: "text-xl font-extrabold" }, "Listen to the patient"),
        h(Box, {
          val: patientText,
          set: setPatientText,
          lang: "ta-IN",
          noise,
          auto: 1,
          badge: "Wispr Flow Ready • Click Box & Speak Tamil/Tanglish",
          ph: "Click here & speak Tamil / Tanglish… e.g. “Nenju erichal, moochu muttuthu”",
        }),
        h(
          "button",
          { className: "btn w-full", disabled: busy, onClick: analyze },
          busy ? "Analysing…" : [Icon(ICONS.bolt, 20), "Generate Clinical Triage"]
        ),
        errBox
      ),
      tri &&
        h(
          "div",
          { className: "card p-5 space-y-4 pop" + (tri.red.length ? " redcard" : "") },
          tri.red.length > 0 &&
            h(
              "div",
              { className: "flag" },
              Icon(ICONS.alert, 26),
              h(
                "div",
                null,
                h("div", { className: "text-sm tracking-wide" }, "RED FLAG ALERT"),
                tri.red.map((f, i) => h("div", { key: i }, f))
              )
            ),
          h(
            "div",
            { className: "grid sm:grid-cols-2 gap-4" },
            Field("Chief Complaint", "b-teal", tri.cc),
            Field("Duration", "b-slate", tri.dur)
          ),
          h(
            "div",
            { className: "space-y-1.5" },
            h("span", { className: "badge b-slate" }, "Associated Symptoms"),
            h(
              "div",
              { className: "flex flex-wrap gap-2" },
              tri.sym.length
                ? tri.sym.map((s, i) => h("span", { key: i, className: "badge b-teal", style: { fontSize: 15 } }, s))
                : h("span", { className: "mut" }, "None reported")
            )
          ),
          h("button", { className: "btn w-full", onClick: () => setStage(1) }, "Proceed to Consult", Icon(ICONS.arrow, 20))
        )
    );
  } else if (stage === 1) {
    body = h(
      "div",
      { className: "space-y-4", key: "b" + seq },
      noKeyBanner,
      h(
        "div",
        null,
        h("div", { className: "text-sm font-bold mut mb-2" }, "SUGGESTED FOLLOW-UP QUESTIONS (TAMIL)"),
        tri && tri.q.length
          ? h(
              "div",
              { className: "grid md:grid-cols-3 gap-3" },
              tri.q.map((q, i) =>
                h(
                  "div",
                  { key: i, className: "card p-4 space-y-2" },
                  h("div", { className: "font-bold text-lg" }, q.english),
                  h("div", { className: "text-lg" }, q.tamil),
                  h("button", { className: "pill", onClick: () => logQuestion(q) }, "🔊 Speak Tamil")
                )
              )
            )
          : h("div", { className: "card p-4 mut" }, "Run Patient Listen first to get context-aware Tamil follow-up questions.")
      ),
      qaCard,
      h(
        "div",
        { className: "card p-5 space-y-3" },
        h("div", { className: "text-xl font-extrabold" }, "Dictate prescription"),
        h(Box, {
          val: doctorText,
          set: setDoctorText,
          lang: "en-IN",
          noise,
          auto: 1,
          badge: "Wispr Flow Ready • Click Box & Speak Rx",
          ph: "e.g. Give Tab. Pantoprazole 40mg once daily before breakfast for 5 days, and Tab. Paracetamol 650mg SOS for fever",
        }),
        h(
          "button",
          { className: "btn w-full", disabled: busy, onClick: generateRx },
          busy ? "Building slip…" : [Icon(ICONS.bolt, 20), "Generate Dual OPD Slip"]
        ),
        errBox
      )
    );
  } else {
    body = !rx
      ? h("div", { className: "card p-6 mut text-center" }, "No prescription yet — dictate one in step 2.")
      : h(
          "div",
          { className: "grid md:grid-cols-2 gap-4 items-start" },
          // English Rx for the pharmacist / case sheet
          h(
            "div",
            { id: "rx", className: "card p-0 overflow-hidden" },
            h(
              "div",
              { className: "rxhead" },
              h(
                "div",
                null,
                h("div", { className: "font-extrabold text-lg" }, "SwasthVani · Official Rx"),
                h("div", { className: "text-sm opacity-90" }, "English · for pharmacist")
              ),
              h("div", { className: "text-sm" }, new Date().toLocaleDateString("en-IN"))
            ),
            h(
              "div",
              { className: "p-5 space-y-3" },
              tri &&
                tri.red.map((f, i) =>
                  h("div", { key: i, className: "flag", style: { fontSize: 15 } }, Icon(ICONS.alert, 20), h("span", null, f))
                ),
              tri &&
                h(
                  "div",
                  null,
                  h("span", { className: "mut text-sm font-bold" }, "C/O  "),
                  h("span", { className: "font-semibold" }, tri.cc + " × " + tri.dur)
                ),
              h("div", { className: "text-4xl font-serif teal leading-none" }, "℞"),
              rx.e.map((r, i) =>
                h(
                  "div",
                  { key: i, className: "rxline" },
                  h("div", { className: "font-bold" }, i + 1 + ". " + r.drugName + " " + r.dosage),
                  h(
                    "div",
                    { className: "mut text-sm" },
                    [r.frequency, r.timing, r.duration].filter(Boolean).join(" · ") + (r.notes ? " — " + r.notes : "")
                  )
                )
              ),
              h("div", { className: "pt-6 text-xs mut" }, "Schedule: Morning-Afternoon-Night"),
              h("button", { className: "btn w-full", onClick: copySlip }, Icon(ICONS.print, 20), copyLabel)
            )
          ),
          // Tamil care guide for the patient
          h(
            "div",
            { className: "card p-5 space-y-4" },
            h("div", { className: "text-xl font-extrabold teal" }, "நோயாளி வழிகாட்டி · Patient Care Guide"),
            rx.t.map((t, i) =>
              h(
                "div",
                { key: i, className: "tcard" },
                h("div", { className: "text-2xl font-bold" }, t.medicineTamil),
                h(
                  "div",
                  { className: "flex gap-2 flex-wrap my-3" },
                  [
                    ["🌞 காலை · Morning", t.morning],
                    ["☀️ மதியம் · Afternoon", t.afternoon],
                    ["🌙 இரவு · Night", t.night],
                  ].map(([label, on], k) => h("span", { key: k, className: "tpill" + (on ? " on" : "") }, label)),
                  t.foodTimingTamil && h("span", { className: "tpill food" }, "🍽️ " + t.foodTimingTamil)
                ),
                h("div", { className: "text-xl leading-snug" }, t.spokenTamilInstruction)
              )
            ),
            h(
              "button",
              { className: "playbig", onClick: () => speak(rx.t.map((t) => t.spokenTamilInstruction).join(" . ")) },
              Icon(ICONS.spk, 30),
              h("span", null, "🔊 தமிழில் கேளுங்கள்", h("small", null, "Play Tamil Instructions"))
            )
          )
        );
  }

  // ---- Page shell --------------------------------------------------------------
  const engineDot = ai_ok === null ? "#94A3B8" : ai_ok ? "#16A34A" : "#F59E0B";
  const engineText = ai_ok === null ? "Checking…" : ai_ok ? "AI Engine · Groq" : "AI key not set";

  return h(
    "div",
    null,
    h(
      "div",
      { className: "top" },
      h(
        "div",
        { className: "max-w-5xl mx-auto px-4 pt-3 pb-2 space-y-3" },
        h(
          "header",
          { className: "flex items-center justify-between gap-2" },
          h(
            "div",
            { className: "flex items-center gap-2" },
            h("div", { className: "logo" }, "🩺"),
            h(
              "div",
              null,
              h("div", { className: "text-xl font-extrabold leading-tight" }, "SwasthVani"),
              h("div", { className: "mut text-xs hidden sm:block" }, "OPD Clinical Co-Pilot")
            )
          ),
          h(
            "div",
            { className: "flex items-center gap-2" },
            h(
              "button",
              { className: "pill " + (noise ? "nz" : ""), onClick: () => setNoise(!noise) },
              h("i", { className: "dot" + (noise ? " live" : "") }),
              h("span", { className: "hidden sm:inline" }, "Ward Noise Filter "),
              noise ? "ON" : "OFF"
            ),
            h(
              "span",
              { className: "pill static", title: "AI runs on the server" },
              h("i", { className: "dot", style: { background: engineDot } }),
              h("span", { className: "hidden sm:inline" }, engineText)
            ),
            h(
              "button",
              { className: "resetbtn", onClick: reset },
              Icon(ICONS.reset, 18),
              h("span", { className: "hidden sm:inline" }, "Next Patient")
            )
          )
        ),
        h(
          "nav",
          { className: "seg" },
          STEPS.map((s, i) =>
            h(
              "button",
              { key: i, className: stage === i ? "on" : "", onClick: () => setStage(i) },
              h("span", { className: "num" }, stage > i ? Icon(ICONS.check, 14) : i + 1),
              h(
                "span",
                { className: "text-left leading-tight" },
                h("b", null, s[0]),
                h("small", { className: "hidden sm:block" }, s[1])
              )
            )
          )
        ),
        stage === 1 &&
          h(
            "div",
            { className: "mini pop" },
            tri
              ? [
                  h("span", { key: "c", className: "badge b-teal" }, "CC"),
                  h("b", { key: "t" }, tri.cc + " · " + tri.dur),
                  tri.sym.length > 0 && h("span", { key: "s", className: "mut text-sm" }, tri.sym.join(", ")),
                  ...tri.red.map((f, i) => h("span", { key: "r" + i, className: "badge b-red" }, "🚨 " + f)),
                ]
              : h("span", { className: "mut" }, "No patient symptoms captured yet")
          )
      )
    ),
    h(
      "main",
      { className: "max-w-5xl mx-auto px-4 py-4" },
      body,
      h(
        "footer",
        { className: "text-center text-xs mut py-5" },
        "SwasthVani is a clinical communication aid. Doctors must verify all transcribed notes and prescriptions before clinical use."
      )
    )
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(h(App));
