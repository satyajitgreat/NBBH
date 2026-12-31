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

## Check facts in English and Hindi

1. Ask “Does floating ice touch the water underneath it?” or “सर्दियों में झील के ऊपर बर्फ की परत तैरती है। यह परत नीचे के पानी को जमने से कैसे बचाती है?” Check that the answer describes direct contact. The layer slows heat loss to cold air. Follow up with “क्या झील में तैरती बर्फ नीचे के पानी को छूती है? पिछली बात जाँचो। क्या यह परत पानी से गर्मी निकलने की गति धीमी करती है?” The explanation should link to [USGS on density and the waterline](https://www.usgs.gov/water-science-school/science/water-density) and [University of Idaho on insulation](https://iwrri.uidaho.edu/what-happens-beneath-the-ice/).
2. Ask “Can I see the Moon in a bright morning sky?” then “Why can’t I see it every morning?” Try “चाँद दिन में कैसे दिखता है?” and “वह हर सुबह क्यों नहीं दिखता?” Compare the answers with the NASA links. Try **Hint first** or **Quiz me**. The links appear when the explanation is visible or after a correct practice answer.
3. Ask about a satellite in orbit or a bat finding prey. Ask how speed changes in a lower circular orbit or how the bat judges distance. A new question about an unrelated subject must never inherit a previous citation.

The server selects short, bilingual statements from `apps/customer/study/evidence.ts`. The claim index stores local paraphrases and reviewed alternatives. The verifier compares every sentence, including qualifiers, after normalizing case, whitespace and punctuation. It checks the final text, including Hindi agreement corrections, before the model response can be signed. A full match returns the text of each claim and its source ID. Adjacent claims sharing a source appear together. The client resolves IDs using the fixed HTTPS registry in `types.ts`. No question or conversation is sent to a source website.

Facts checked against our study sources means that the explanation matches this local collection. It makes no claim about a student's question, a quiz distractor or an earlier answer. Known contradictions and incomplete matches for covered claims are withheld. When evidence is insufficient, the AI response carries an uncertainty notice and no verified citation. The original clay pot and Mars lessons retain their authored source links. The replay remains a historical record.

### Online sources in Explain mode

The customer server checks selected public sources automatically. Set `NBBH_STUDY_LIVE=off` on that server to disable all publisher requests. With the switch off, local lessons, the maths solver, the local model and the reviewed science collection still work. Hints, quizzes and library practice skip live verification.

* For direct questions, the server reads the [World Bank country directory](https://api.worldbank.org/v2/country?format=json&per_page=400), [population](https://data.worldbank.org/indicator/SP.POP.TOTL) and [surface area](https://data.worldbank.org/indicator/AG.SRF.TOTL.K2) series or the [NIH PubChem periodic table](https://pubchem.ncbi.nlm.nih.gov/periodic-table/). It matches one record and constructs the answer directly from its fields. The year beside an observation is the reporting year. The time under the link is when NBBH retrieved the data. The World Bank lists one capital per economy and can have missing entries. Hindi accepts local names and common spellings. For less common elements try the English name or exact chemical symbol.
* Try “What is the capital of Peru?” followed by “What is its population?” and “What about Nepal?” Or try “सोने का रासायनिक प्रतीक क्या है?” followed by “उसका परमाणु क्रमांक क्या है?” and “और चाँदी का?” A linked follow-up carries the last subject and property for a fresh match. The previous answer is never treated as evidence. Clear the context box or choose **New question** to start over.
* For an open-ended answer the local generative model proposes English index terms, including for Hindi questions. NBBH looks them up in the current [OpenStax](https://openstax.org/) Biology 2e, Chemistry 2e, Physics, Astronomy 2e or Principles of Economics 3e textbook index. Only an exact index match can lead to a section request. The server locates the term's own paragraph and asks the local model whether it supports the answer. It displays a short English excerpt and section link only after a positive comparison. The UI distinguishes this fallible AI judgment from a direct record lookup. A reported contradiction withholds the answer. An insufficient match, missing term or site failure leaves the draft unverified. An unavailable direct record gets a retry message.
* This is selective coverage. There is no general-purpose web crawl, guarantee of truth or second independent model. Source coverage, changes to page markup and translation errors can affect results. Verify important answers with a teacher.

The server requests whole datasets, book indexes and publisher-listed sections. Neither the model nor a student can supply a URL. Questions, local model credentials, private headers, school records and answers are excluded from outbound requests. Publishers can see the server's IP address, timing, dataset and textbook section requested. Clicking a citation visits the publisher in a separate tab without a referrer. The server follows no redirects and caps source requests at four concurrent downloads per process. It bounds body sizes, respects cancellation and caches up to 12 public documents in memory for five minutes. Cache hits retain the original timestamp. Never store questions in the cache.

#### When PubChem is slow or unavailable

The Study Room fetches the whole periodic table. Concurrent lookups share one download, and a student who cancels does not interrupt another student's question. The server tries PubChem at most three times within six seconds. Each attempt has a 2.2-second timeout. Temporary network errors, throttling and transient server errors trigger increasing delays with jitter. The server respects `Retry-After` and moves to the next publisher if waiting would take too long.

The first alternative is the [CIAAW table](https://ciaaw.org/atomic-weights.htm) covering elements 1–118. The next is [NIST Table 1](https://physics.nist.gov/PhysRefData/XrayMassCoef/tab1.html), which covers elements 1–92. Each alternative gets up to 2.75 seconds within the 12-second request deadline. The server checks every atomic number, symbol and name against the identity list in `elements.ts` before caching the table. The list alone cannot supply a verified answer. If a source changes its schema, review the parser and identity columns against the publishers before accepting new data.

The English and Hindi views identify the publisher that supplied the record and show its original retrieval time. A fallback stays available during the five-minute cache window. If no valid source covers the requested element, the server withholds the answer. No student needs to retry manually when an alternate source succeeds.

Run `node --test tests/teacher-online.mjs` for deterministic provider tests. To exercise real publisher data, start the customer server with outbound HTTPS enabled, set `CHROMIUM` and `NBBH_TEST_WEB_PORT` (default 4167), then run `node tests/teacher-online-ui.mjs`. This separate smoke test uses synthetic questions and depends on internet access. It does not run in offline CI.

When extending coverage, check the relevant passage of the primary source, add a fixed link and one fact per statement in each language, then test both correct and misleading variants. Keep figures and negations intact. Run the teacher tests and the browser journey below. Periodically recheck publisher links as the local collection does not automatically refresh.

### Monitor retries from the staff portal

Sign in as an administrator and open **Schools → Study Room sources**. The family activity panel shows up to 12 recent periodic table downloads in the current family server process. It counts shared downloads once and shows cache hits, elapsed time, retry attempts, provider status and the source that passed validation. A successful HTTP response with a malformed table is marked rejected. The report does not identify students, store conversations or indicate whether a particular student received an answer. Restarting the family process clears this history.

For a temporary outage of the periodic table sources, **Explain** keeps the English or Hindi question in memory and shows a safe message without an answer or citation. After 6.5 seconds the page submits the same question and context once to the local teacher endpoint. Only a verified online answer can complete recovery. If the retry fails, automatic checking stops and the student can try later. **Stop recheck** keeps the draft. Editing, changing the mode, class, language or context, starting another question, and leaving the page cancel the queued check. A manual submission replaces the queued check. Ambiguous matches, malformed tables and permanent publisher errors do not start the timer. Failed lookups are never cached.

Use **Run all three checks** for the Class 8 Hindi copper question and follow-up. Check A simulates three PubChem 503 responses and leaves CIAAW and NIST live. Check B also simulates a CIAAW 503. **All three sources offline** simulates five 503s across the three publishers, verifies the safe response, then restores live access after 6.5 seconds. Its separate cache is reused across both stages. The live recheck can also fail, in which case the panel shows the failure and stops. Only verified answers matching the expected copper facts are displayed. The atomic-number follow-up uses the first answer's subject, table and retrieval time. These checks do not affect family traffic.

The administrator can start a new run once every 30 seconds per process. During a run or cooldown the same request reads existing results. Normal updates are every 15 seconds while visible, with faster updates during checks. **Pause updates** stops polling, and **Refresh now** reads once. Admin verification may need renewing under **Staff access**.

The standard `./ops up --env local` and `./ops verify --env test` start scripts generate an ephemeral key. For local Docker Compose or separately launched processes, supply the same fresh 32-byte lowercase hex secret as `NBBH_STUDY_MONITOR_KEY` to the API and customer servers only. Keep it out of source control and browser settings. For example, generate it with `openssl rand -hex 32`. The API contacts the local family server on port 4102 or the private Compose service named `customer`. Restart both processes together after key rotation. Missing or mismatched keys disable the dashboard connection. Setting `NBBH_STUDY_LIVE=off` on the customer process disables the checks too. Only the customer server needs outbound publisher access. Keep the monitor internal and use an isolated private network. The dashboard reports one process at a time and does not aggregate across replicas.

The staff API validates the administrator session and audits access at `GET /api/v1/admin/study-sources` and `POST /api/v1/admin/study-sources/check`. The check accepts an empty JSON object. The monitor does not forward browser credentials or accept questions, arbitrary URLs or publisher data from the staff browser. The server-to-server endpoint rejects missing credentials. Run `node --test tests/study-sources.mjs` for offline checks. The disposable ERP browser test in `tests/study-sources-ui.mjs` verifies the real access controls and monitor connection, then uses a synthetic drill response to test the display without external traffic.

### Walk through automatic recovery

Families can open **Study Room → Recovery demo** in English or Hindi. Administrators can use **Schools → Study Room sources**. Both start with **Recorded example**. Press **Play replay**, pause, move back or forward, or select any of the five stages. The recording makes no publisher requests. Normal staff dashboard refreshes are independent of playback.

1. **Source check** shows five simulated 503 responses across PubChem, CIAAW and NIST.
2. **Safe response** keeps the Hindi copper question visible and withholds the answer and citation.
3. **Automatic retry** shows the wait before one fresh lookup.
4. **Verified answer** displays Cu and a link to the table that passed validation.
5. **Follow-up** resolves “इसका” to copper and shows atomic number 29 from the same cached table.

The bundled walkthrough combines the staff and classroom checks recorded on revision `cf9b5c8`. Stage one uses the staff trace. The other stages use the classroom trace, including the observed 6.576 second wait and CIAAW fallback. The recording contains only fixed exercise data. It remains available when live checks are off.

**Run live demo** in the family portal starts the fixed Class 8 exercise. **Run all three checks** in the staff portal runs the authenticated diagnostics. Each simulates the first outage, then uses the live source lookup after the configured 6.5 second wait. The source and timing can differ from the recording. If verification fails, the live panel withholds the result. After success, **Replay this run** steps through that run in memory. **Recorded example** switches back to the bundled example.

The family page sends an empty JSON object to `POST /api/teacher-recovery` on the same origin and reads progress with `GET`. It omits cookies and accepts no custom question, destination or student details. One exercise is shared per family server process with a 30 second cooldown. It uses a separate cache and never returns staff metrics, family activity or another student's conversation. A process restart clears it. Use a single process or session affinity for the duration of the check. `NBBH_STUDY_LIVE=off` disables live exercises. The family browser checks in `tests/study-tour-ui.mjs` run through `tests/teacher-ui.mjs`.

#### Compare saved live runs in the staff portal

In **Schools → Study Room sources**, administrators can open **Saved walkthrough** to review the 12 original staff screens from 30 December 2026. The first two show where to start each replay. **CIAAW fallback** and **PubChem direct** jump to the five stages of each recording. Use **Play**, **Pause**, **Back**, **Next**, the slider or the arrow keys. Select **Zoom** to read the Hindi exchange on a small display. Changing stages, zooming or hiding the tab pauses playback.

**Download offline copy** saves a standalone HTML file. Open it in a browser to play without a connection or an ERP session. Keep that file with staff training materials. Anyone with the file can view its fixed demo images. It contains no session credentials or student history. The portal fetches the images only when an administrator opens the viewer. Playback does not run publisher checks.

In **Study Room sources**, choose **Open guided replay** to open `/#recovery-replays` in a new tab. Administrators can bookmark this link or open it before signing in. It starts the CIAAW recording and then the PubChem recording. **Play both runs** starts the same sequence in the current tab. Neither option starts new source checks or grants additional permissions.

The portal holds the first follow-up for six seconds before advancing. Use **Pause replay** and **Play replay** to pause and resume, or **Restart both runs** to return to the start. Selecting an individual recording or stage leaves continuous playback.

In **Schools → Study Room sources → Saved live runs**, choose **CIAAW fallback** or **PubChem direct**. Both recordings come from the fixed Hindi exercise on 30 December 2026, revision `7518ad7`. Selecting a recording pauses playback and returns to its first stage. Use **Play replay**, **Pause replay**, the numbered stages or **Back** and **Next**. **Recorded example** returns to the original walkthrough. The selected replay stays separate from live dashboard refreshes.

| Recording | Simulated outage | Observed wait | Live recheck | Follow-up |
| --- | ---: | ---: | --- | --- |
| Study Room · CIAAW fallback | 1,059 ms | 6,618 ms | Three unavailable PubChem attempts, then CIAAW verified the table in 4,316 ms total | 1 ms from cache |
| Staff portal · PubChem direct | 839 ms | 6,504 ms | PubChem verified the table on its first attempt in 1,397 ms | 1 ms from cache |

The observed wait runs from the end of each simulated outage to the start of its live recheck. The configured wait is 6.5 seconds. Each recording preserves its own five stages, verified table link and cached follow-up. Playback works with live checks disabled. It uses only the fixed exercise traces bundled in the staff app, with no credentials or student history. **Run all three checks** still starts separate administrator diagnostics.

## Try the pilot

1. Choose Class 5 and **Hint first**. Ask `What is 1/2 + 1/4?` Reveal the explanation, then try the different fraction problem. A wrong choice offers another attempt and an optional worked answer.
2. Choose Class 8, select **Explain** and ask `3x + 5 = 20 हल करो` in Hindi. Check the value by substitution.
3. Choose Class 12 and ask `What does a derivative mean?` Use **Explain more simply** and **Go deeper** on library answers, or ask the same follow-ups in Hindi. Switch between Hindi and English. Try **Quiz me** and open the explanation when ready.
4. Try a question from **More practice topics**. Starter questions change by class band. The library has selected examples across science, maths, grammar and economics. It does not cover a whole board syllabus.

## Guided practice

Choose **Guide me** or **साथ सीखें** at `/teacher`. The first two activities work with the normal customer server and no model.

* Ask `1/2 + 1/4` and try `6` as the common denominator. Read the feedback, then try `4`. The coach accepts equivalent fractions, exact decimals and Devanagari numerals. For simple arithmetic, linear equations, percentages and sums or differences of fractions, each practice set includes the original problem and two related problems. Clues, corrections and revealed steps prompt extra support. Only unassisted solutions count as independent. Step entry and practice progress stay in the page's memory.
* Ask `What is gravity?` or `गुरुत्वाकर्षण क्या है?` and try the prediction after the first check. Across 24 topics the second question changes the situation. The lever lesson uses [OpenStax on simple machines](https://openstax.org/books/college-physics-2e/pages/9-5-simple-machines).
* With Gemma or Qwen running, ask a new learning question such as `What is inertia?` and try your own explanation. The tutor requests one feedback message and one question at a time. It can give a smaller hint or open a full explanation. Authored corrections are labelled **Study note** and include a source. Model output can still be incorrect. This mode gives no AI marks or grades.
* Choose **New question** before handing the device to another learner. The context checkbox controls the next request. Changing the class or language restarts a guided chat from the original question.

The tests in `tests/teacher-coach.mjs` use synthetic questions and stubbed model output. The browser check in `tests/teacher-coach-ui.mjs` covers mobile and desktop use and checks that individual maths attempts stay off the network.

## How answers are chosen

The student screen calls a dedicated Next.js route at `POST /api/teacher`. The route accepts a bounded question, class, answer language, learning mode and optional context from the preceding exchange. It never needs a family account. It does not call the warehouse, staff or order APIs.

1. The client and server check for common personal data and sensitive situations. These are limited protective checks. They can miss context and are not a substitute for safeguarding and supervised testing.
2. Integer arithmetic, signed results, simple one-variable linear equations, percentages and addition or subtraction of fractions use a bounded parser. Exact fractions are preserved. No expression is executed.
3. Practice cards use authored bilingual lessons. Hints, examples and a separate three-choice exercise are available without a model.
4. The multilingual E5 pilot uses a real neural model to select an authored explanation and practice exercise. Questions outside the available material may be declined. The generative option below generates open-ended responses. With no model configured the portal stays in practice mode.

## Run the generative teacher locally on Windows x64 and Linux x64

On Linux use a compatible x64 system with `curl` and `tar`. The commands are identical in Bash and PowerShell. Use `export NBBH_TUTOR_MODEL=qwen3.5-2b` in both Bash terminals for the optional smaller model. The launcher verifies the pinned model and runtime archive during installation. A standard Compose launch uses the lesson library and maths by default.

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

* After input screening and context validation, exact maths and supported science lessons take precedence. Other typed questions can request new text. Both generative providers check explanations against the local evidence collection. These checks can miss errors or decline valid answers.
* **Hint first** generates a clue with an option to request the explanation. **Quiz me** asks a practice question. Try an answer in the next message for feedback. These modes return to **Explain** after a generated turn. **Guide me** stays selected for a reply.
* The browser sends at most the previous exchange and, during guided AI practice, the original question. The server checks an authentication tag over this context. The coaching model receives the original topic, last tutor reply and new attempt as data. A previous learner attempt is used only for validation. After an authored lesson only the previous question is available. Clearing the checkbox omits context. No transcript is saved to the ERP.
* The tutor corrects two observed Hindi agreement errors before signing the reply. It handles singular city descriptions such as “नेपाल का सबसे बड़ा शहर है” and time comparisons such as “जितने कम समय में”. This keeps the on-screen answer and follow-up context identical. Other Hindi wording still needs educator review.
* The worker listens on 127.0.0.1:4166 and the portal on 127.0.0.1:4167. The launcher uses the private key in `.local/study-gen/worker.key` for this machine. Keep this folder private. The key is never included in client responses. The server selects the model and endpoint. Runtime downloads, tools, external fallback, server logs, the built-in llama.cpp web UI and reusable prompt caches are disabled for the worker.
* The worker accepts one generation at a time, with a 240-second API deadline. The portal has a cancel control. No streaming text is shown before the output checks run. OpenStax comparisons add local model calls within this deadline. It can produce inaccurate or inappropriate answers in either language. This is a supervised pilot.

The lower-memory experimental alternative is [Qwen3.5 2B](https://huggingface.co/Qwen/Qwen3.5-2B) with [Q4_K_M weights](https://huggingface.co/unsloth/Qwen3.5-2B-GGUF/tree/f6d5376be1edb4d416d56da11e5397a961aca8ae). To benchmark it, set `$env:NBBH_TUTOR_MODEL = "qwen3.5-2b"` in both terminals before installing and starting it. Use the same model setting for all three commands. Only one local teacher may own port 4166. This variant produced factual errors during adult testing, including an incorrect capital and an incorrect count of pairs.

Run `node --test tests/teacher.mjs tests/teacher-generative.mjs tests/teacher-science.mjs tests/architecture.mjs` for offline checks. For the original model-only smoke test, start the customer server with `NBBH_STUDY_LIVE=off`. With both servers running and `CHROMIUM` pointing to a Chrome or Chromium executable, run `node tests/teacher-chat-ui.mjs 5:en 8:hi 7:hi:typed 1:en:typed`. The first two exercise checked science answers and the last two exercise live generation. The optional `NBBH_TUTOR_PREVIEW=1` captures the synthetic demonstrations. The browser test checks selected factual expectations and confirms that the second request includes only the previous question for checked science or the authenticated exchange for generated responses.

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

The existing `./ops verify --env test` job runs `node --test tests/teacher.mjs tests/teacher-generative.mjs tests/teacher-replay.mjs tests/teacher-science.mjs tests/teacher-online.mjs` with synthetic provider replies, then `node tests/teacher-ui.mjs` and `node tests/teacher-replay-ui.mjs` against the built family portal. The browser follows the Study Room link from the mobile bookshop and exercises actual requests, both earthen-pot explanations, source links, incorrect and correct answers, language changes, a 320-pixel screen, blocked personal data and a cross-origin rejection. Replay checks verify all 16 answers, controls, highlighted text, reload and a blank new exercise with no teacher API calls. CI needs no model download or cloud credentials.

For the real Hindi regression, run `node tests/teacher-chat-ui.mjs 7:hi:typed 8:hi` with the local worker and portal running. Check the capital and currency conversation, then the echolocation follow-up. Set `NBBH_TEST_WEB_PORT` to override the default local test port and `CHROMIUM` to select the browser executable.

Questions stay in page memory for the active exercise. The code uses no-store responses and omits credentials. No question is written to the ERP. Before a student rollout, verify infrastructure and model logging settings, apply network-level rate limits, and arrange school safeguarding, consent and incident handling. The in-memory request cap is per process and per direct network peer. A reverse proxy may share one peer between students.

Review both languages with educators for factual accuracy, reading level and safe refusals. Check translated maths, unsupported questions, shared devices and genuine model output with adult testers first. The tutor should support a classroom teacher and must never determine marks or student eligibility.
