# NBBH ERP 9.38.0 Study Room

The family portal links to `/teacher`. Use English or Hindi and select Class 1 through Class 12. On a shared device, choose **New question** to clear the previous response, then close the tab. Switching languages reopens the last answered question if the editor is empty.

The family bookshop and Study Room run in the same customer app. The usual ERP startup provides practice mode when no model is configured. To enable local generation, start the worker and the customer app as described below. The bookshop uses the existing ERP API at `127.0.0.1:4100` by default. Only the customer app needs the tutor configuration. Do not pass a worker key to browser builds or other ERP services.

## Replay the Study Room demo

Use **Study Room replay · Classes 1–12** in the bookshop footer or **Study room → Replay 16 answers** on an empty question screen. The replay at `/teacher/replay` is available in practice mode too. **Play** advances at a reading pace. **Pause**, **Previous**, **Next** and class buttons let a family read at its own pace. Changing classes or hiding the page pauses playback. The URL records the class, turn and menu language so families can return to a saved example.

The 12 initial answers and four follow-ups came from synthetic questions in the local Gemma 4 E2B demo. Classes 1, 7, 8 and 12 show the prior exchange with the follow-up. Switching the menu language keeps the captured words intact. With the local portal running on port 4167, open the [Class 7 geography example](http://127.0.0.1:4167/teacher/replay?class=7&turn=1&lang=hi) and [Class 8 science follow-up](http://127.0.0.1:4167/teacher/replay?class=8&turn=2&lang=hi) to see the Hindi corrections.

**Ask a new question** opens a fresh Study Room in the example's language and class. The replay reads only the bundled `apps/customer/study/replay.json` fixture. It never imports a family's messages, sends the examples to an inference worker or writes to an ERP account. Do not add actual student messages. The test in `tests/teacher-replay.mjs` pins the original demo text and highlights.

## Check a science explanation

1. Open Class 7 and ask “Why does water stay cool in an earthen pot in summer?” Choose **Hint first** and then **Show explanation**. Check that the answer puts the pores in the clay wall. Water seeps through them to the outside, where evaporation takes heat from the pot and its contents.
2. In Hindi, ask “गर्मियों में मिट्टी के घड़े का पानी अपने आप ठंडा कैसे हो जाता है?” Follow with “इसमें छोटे-छोटे छिद्रों और वाष्पीकरण की क्या भूमिका है? पानी भाप बनते समय ऊष्मा कहाँ से लेता है?” The explanation should mention the outside surface and the heat taken from the pot and water. Try **अभ्यास** and select an answer for feedback.
3. Ask about humidity or a sealed wall. The lesson explains how these affect cooling. For an unrelated question, use **New question** or clear the context checkbox. Try “Which planet is called the Red Planet?” followed by “Why is its surface red?”

These two topics use bilingual lessons stored in `apps/customer/study/science.ts`. They work without a model. The **Source** link identifies the basis for each lesson. The cooling explanation follows the [Surat Science Centre discussion of the matka](https://www.suratmunicipal.gov.in/Content/Documents/Services/ScienceCentre/NEWSLetter/December2019EngNewsLetter.pdf#page=3). See also [MIT D-Lab on airflow and humidity](https://d-lab.mit.edu/sites/default/files/inline-files/Evaporative%20Cooling%20Best%20Practices%20Guide.pdf#page=20) and [NASA on the colour of Mars](https://science.nasa.gov/mars/facts/). The server matches the question locally. Only opening a source link visits another site, without including the question. A follow-up on a sourced lesson can keep its original topic question as the context.

## Try the pilot

1. Choose Class 5 and **Hint first**. Ask `What is 1/2 + 1/4?` Reveal the explanation, then try the different fraction problem. A wrong choice offers another attempt and an optional worked answer.
2. Choose Class 8, select **Explain** and ask `3x + 5 = 20 हल करो` in Hindi. Check the value by substitution.
3. Choose Class 12 and ask `What does a derivative mean?` Use **Explain more simply** and **Go deeper** on library answers, or ask the same follow-ups in Hindi. Switch between Hindi and English. Try **Quiz me** and open the explanation when ready.
4. Try a question from **More practice topics**. Starter questions change by class band. The library has selected examples across science, maths, grammar and economics. It does not cover a whole board syllabus.

## How answers are chosen

The student screen calls a dedicated Next.js route at `POST /api/teacher`. The route accepts a bounded question, class, answer language, learning mode and optional context from the preceding exchange. It never needs a family account. It does not call the warehouse, staff or order APIs.

1. The client and server check for common personal data and sensitive situations. These are limited protective checks. They can miss context and are not a substitute for safeguarding and supervised testing.
2. Integer arithmetic, signed results, simple one-variable linear equations, percentages and addition or subtraction of fractions use a bounded parser. Exact fractions are preserved. No expression is executed.
3. Practice cards use authored bilingual lessons. Hints, examples and a separate three-choice exercise are available without a model.
4. The multilingual E5 pilot uses a real neural model to select an authored explanation and practice exercise. Questions outside the available material may be declined. The generative option below generates open-ended responses. With no model configured the portal stays in practice mode.

## Run the generative teacher locally on Windows x64

The local pilot uses the official [Gemma 4 E2B quantized text weights](https://huggingface.co/google/gemma-4-E2B-it-qat-q4_0-gguf/tree/675cff42a74c774d6cb76f76d8eacb49b48c9b93) and the [llama.cpp CPU server](https://github.com/ggml-org/llama.cpp/releases/tag/b13749). Use the repository's Node dependencies and a separate terminal for each running service. From the repository root, run the installer once. It downloads roughly 3.38 GB, checks SHA-256 before use and keeps the weights and executable outside Git under `.local/study-gen`.

```powershell
node scripts/study-local.mjs install
node node_modules/next/dist/bin/next build apps/customer --webpack
node scripts/study-local.mjs model
```

When the model is ready, use the second terminal.

```powershell
node scripts/study-local.mjs web
```

Open the [local Study Room](http://127.0.0.1:4167/teacher). Use the language and class selectors, type a question, or click the local AI example. Keep the context box selected to ask about the previous answer. Use **New question** before sharing the device. The language and class can also be bookmarked as `?class=8&lang=hi`. Questions stay out of page URLs.

* After input screening and context validation, exact maths and supported science lessons take precedence. Other typed questions can request new text. For selected questions on ice, echolocation or orbital motion, a short local note provides context. The server checks explanations for topic relevance and rejects specific contradictions in English and Hindi before returning an answer. These checks can miss errors or decline valid answers. **Related reading** links to background material from USGS, the National Park Service or NASA. It does not certify generated claims.
* **Hint first** generates a clue with an option to request the explanation. **Quiz me** asks a practice question. Try an answer in the next message for feedback. The default returns to **Explain** after a generated turn.
* The API sends at most one preceding exchange when the checkbox is selected. The server verifies an authentication tag before using a previous AI answer as context. Only the immediately preceding question is available after an authored lesson. Clearing the checkbox omits both. No transcript is saved to the ERP.
* The tutor corrects two observed Hindi agreement errors before signing the reply. It handles singular city descriptions such as “नेपाल का सबसे बड़ा शहर है” and time comparisons such as “जितने कम समय में”. This keeps the on-screen answer and follow-up context identical. Other Hindi wording still needs educator review.
* The worker listens on 127.0.0.1:4166 and the portal on 127.0.0.1:4167. The launcher uses the private key in `.local/study-gen/worker.key` for this machine. Keep this folder private. The key is never included in client responses. The server selects the model and endpoint. Runtime downloads, tools, external fallback, server logs, the built-in llama.cpp web UI and reusable prompt caches are disabled for the worker.
* The worker accepts one generation at a time, with a 240-second API deadline. The portal has a cancel control. No streaming text is shown before the output checks run. The tutor has no live search or general fact-checker. It can produce inaccurate or inappropriate answers in either language. This is a supervised pilot.

The lower-memory experimental alternative is [Qwen3.5 2B](https://huggingface.co/Qwen/Qwen3.5-2B) with [Q4_K_M weights](https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/tree/f6d5376be1edb4d416d56da11e5397a961aca8ae). To benchmark it, set `$env:NBBH_TUTOR_MODEL = "qwen3.5-2b"` in both terminals before installing and starting it. Use the same model setting for all three commands. Only one local teacher may own port 4166. This variant produced factual errors during adult testing, including an incorrect capital and an incorrect count of pairs.

Run `node --test tests/teacher.mjs tests/teacher-generative.mjs tests/architecture.mjs` for offline contracts. For actual inference, with both servers running and `CHROMIUM` pointing to a Chrome or Chromium executable, run `node tests/teacher-chat-ui.mjs 5:en 8:hi`. The optional `NBBH_TUTOR_PREVIEW=1` captures the synthetic demonstrations. Use arguments `1:en:typed 7:hi:typed 12:en:typed` to test typed questions beyond the starter suggestions. The real test checks selected factual expectations, uses the UI, asserts that the answers were generated and verifies that the second request carries the previous turn.

## Run the multilingual E5 pilot

Use the repository root and an isolated Python environment. Install the pinned dependencies, download the pinned model files once and run the worker.

```sh
python -m pip install -r scripts/study-requirements.txt
python scripts/study_setup.py
python scripts/study_model.py
```

In a second terminal set `NBBH_TUTOR_MODEL=multilingual-e5-small` on the **customer server**. For a local PowerShell session with Node dependencies installed, run

```powershell
$env:NBBH_TUTOR_MODEL = "multilingual-e5-small"
node node_modules/next/dist/bin/next dev apps/customer -H 127.0.0.1 -p 4165
```

Open [Study Room](http://127.0.0.1:4165/teacher). Try the local AI suggestion and ask a follow-up with the context box checked. The preceding question and one topic label are sent with the new question. Earlier answers are only shown on screen. Clearing the checkbox or choosing **New question** drops that context for the next request.

| Class | Ask | Follow up |
| --- | --- | --- |
| 1 | How is a shadow made? | Why does it follow me? |
| 5 | What is an echo? | Why is it louder in an empty room? |
| 8 | इंद्रधनुष कैसे बनता है? | इसमें अलग-अलग रंग क्यों दिखते हैं? |
| 12 | ओम का नियम समझाओ। | अगर प्रतिरोध दोगुना हो जाए तो क्या होगा? |

The [multilingual E5 model](https://huggingface.co/intfloat/multilingual-e5-small) runs via [ONNX weights](https://huggingface.co/Xenova/multilingual-e5-small/tree/761b726dd34fb83930e26aab4e9ac3899aa1fa78). The installer verifies the model and tokenizer checksums in the ignored `.local/e5-small` folder. The worker starts without downloading anything. It binds only to 127.0.0.1 on port 4164, accepts one inference at a time and never receives browser credentials. It returns a topic, section and matching score, without any free-form model output. The portal supplies the grade and language to the local lesson renderer.

The worker computes normalized multilingual embeddings for the example questions in `apps/customer/study/questions.json`. It compares a new question to them, giving limited extra weight to shared words and the previous topic. A low score produces a request to try another question. Similarity thresholds are pilot heuristics, not accuracy estimates. The index covers 18 topics, including follow-up sections for shadows, echoes, rainbows and Ohm’s law. Other topics have one core lesson. A match can be wrong and a valid question may be missed. Edit both the example questions and their corresponding lesson sections when extending coverage. Restart the worker and customer server after changes.

Run `node tests/teacher-live.mjs --matrix` with the worker running for paired English and Hindi questions across all 12 classes. Then run `node tests/teacher-live.mjs` with `NBBH_TEST_WEB_PORT` and `CHROMIUM` set to the local portal port and browser executable. Both checks require real model inferences. The optional `NBBH_TUTOR_PREVIEW=1` saves synthetic browser examples locally.

## Other local provider option

The default is practice mode. With a locally installed, school-approved Ollama model, set `NBBH_TUTOR_MODEL` in the **customer server** environment to the exact local model name, then restart the customer server. Leave it unset to stay in practice mode. The server uses the [local chat API](https://docs.ollama.com/api/chat) at `127.0.0.1:11434/api/chat` with a bounded structured response. In containers, loopback means the same network namespace. Keep cloud inference disabled on the model server. The application does not download or start an Ollama model.

The student can uncheck the previous-question option. The model receives no tools, directory, browser cookies, session keys or database connection. The service limits concurrent generations to two per process and has a 30-second model deadline. No remote fallback, API key, model cost, GCP resource or persistent student profile is configured.

## Checks and release limits

The existing `./ops verify --env test` job runs `node --test tests/teacher.mjs tests/teacher-generative.mjs tests/teacher-replay.mjs tests/teacher-science.mjs` with synthetic provider replies, then `node tests/teacher-ui.mjs` and `node tests/teacher-replay-ui.mjs` against the built family portal. The browser follows the Study Room link from the mobile bookshop and exercises actual requests, both earthen-pot explanations, source links, incorrect and correct answers, language changes, a 320-pixel screen, blocked personal data and a cross-origin rejection. Replay checks verify all 16 answers, controls, highlighted text, reload and a blank new exercise with no teacher API calls. CI needs no model download or cloud credentials.

For the real Hindi regression, run `node tests/teacher-chat-ui.mjs 7:hi:typed 8:hi` with the local worker and portal running. Check the capital and currency conversation, then the echolocation follow-up. Set `NBBH_TEST_WEB_PORT` to override the default local test port and `CHROMIUM` to select the browser executable.

Questions stay in page memory for the active exercise. The code uses no-store responses and omits credentials. No question is written to the ERP. Before a student rollout, verify infrastructure and model logging settings, apply network-level rate limits, and arrange school safeguarding, consent and incident handling. The in-memory request cap is per process and per direct network peer. A reverse proxy may share one peer between students.

Review both languages with educators for factual accuracy, reading level and safe refusals. Check translated maths, unsupported questions, shared devices and genuine model output with adult testers first. The tutor should support a classroom teacher and must never determine marks or student eligibility.
