
const eventList = document.getElementById("event-list");
const quizArea = document.getElementById("quiz-area");
const quizContent = document.getElementById("quiz-content");

const tournamentList = document.getElementById("tournament-list");
const tournamentResultsList = document.getElementById("tournament-results-list");

let currentParticipant = null;
let currentQuestions = [];

let currentQuestionIndex = 0;
let participantAnswers = {};

let questionTimer = null;
let questionDeadline = null;

let quizActive = false;
let quizReady = false;
let quizSubmitting = false;
let fullscreenExitHandled = false;
let pendingExitSubmission = false;
let questionChanging = false;


// =========================================
// HTML AND IMAGE SAFETY
// =========================================

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function safeImageSrc(value) {
  if (!value || typeof value !== "string") return "";

  try {
    const url = new URL(value);

    if (url.protocol !== "https:") return "";

    return escapeHTML(url.href);
  } catch {
    return "";
  }
}

function formatDate(value) {
  if (!value) return "Not specified";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "Not specified";

  return date.toLocaleString();
}


// =========================================
// LOAD EVENTS
// =========================================

async function loadEvents() {
  if (!eventList) return;

  eventList.innerHTML =
    '<div class="loading-card">Loading events...</div>';

  const { data, error } = await db
    .from("public_event_list")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    eventList.innerHTML =
      `<div class="loading-card">Unable to load events: ${escapeHTML(error.message)}</div>`;
    return;
  }

  if (!data || data.length === 0) {
    eventList.innerHTML =
      '<div class="loading-card">No events available right now.</div>';
    return;
  }

  eventList.innerHTML = data.map(event => `
    <article class="event-card">

      <span class="event-status">
        ${escapeHTML((event.status || "").toUpperCase())}
      </span>

      <h3>${escapeHTML(event.title)}</h3>

      <p>${escapeHTML(event.description)}</p>

      <p>
        <strong>Prize:</strong>
        ${escapeHTML(event.prize || "Not announced")}
      </p>

      <p>
        <strong>Starts:</strong>
        ${escapeHTML(formatDate(event.start_at))}
      </p>

      <p>
        <strong>Ends:</strong>
        ${escapeHTML(formatDate(event.end_at))}
      </p>

      ${
        event.status === "open"
        ? `
          <form class="join-form"
                data-event-id="${escapeHTML(event.id)}">

            <input
              name="participantName"
              type="text"
              minlength="2"
              maxlength="60"
              placeholder="Your name"
              required
            >

            <input
              name="eventCode"
              type="text"
              maxlength="40"
              placeholder="Event code"
              required
            >

            <button class="primary-btn" type="submit">
              Join Event
            </button>

          </form>
        `
        : `
          <p>This event is not accepting participants right now.</p>
        `
      }

    </article>
  `).join("");

  document.querySelectorAll(".join-form").forEach(form => {
    form.addEventListener("submit", joinEvent);
  });
}


// =========================================
// JOIN EVENT + FULLSCREEN
// =========================================

async function joinEvent(event) {
  event.preventDefault();

  const form = event.currentTarget;
  const name = form.elements.participantName.value.trim();
  const code = form.elements.eventCode.value.trim();
  const button = form.querySelector("button");

  button.disabled = true;
  button.textContent = "Opening fullscreen...";

  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
    }

    if (!document.fullscreenElement) {
      throw new Error("Fullscreen was not activated.");
    }

  } catch (error) {
    button.disabled = false;
    button.textContent = "Join Event";

    alert("Fullscreen open nahi hua. Dobara Join Event click karo.");
    console.error(error);
    return;
  }

  button.textContent = "Joining...";

  const { data, error } = await db.rpc("join_event", {
    p_code: code,
    p_name: name
  });

  if (error) {
    button.disabled = false;
    button.textContent = "Join Event";

    await exitFullscreen();

    alert(error.message);
    return;
  }

  currentParticipant = {
    eventId: data.event_id,
    participantId: data.participant_id,
    token: data.participant_token,
    eventTitle: data.event_title
  };

  currentQuestionIndex = 0;
  participantAnswers = {};

  quizActive = true;
  quizReady = false;
  quizSubmitting = false;
  fullscreenExitHandled = false;
  pendingExitSubmission = false;
  questionChanging = false;

  await showQuiz();
}


// =========================================
// LOAD QUESTIONS
// =========================================

async function showQuiz() {
  if (!currentParticipant) return;

  quizArea.classList.remove("hidden");
  quizContent.innerHTML = "<p>Loading questions...</p>";

  document.getElementById("quiz-title").textContent =
    currentParticipant.eventTitle;

  quizArea.scrollIntoView({ behavior: "smooth" });

  const { data, error } = await db.rpc(
    "get_event_questions",
    {
      p_event_id: currentParticipant.eventId,
      p_participant_id: currentParticipant.participantId,
      p_token: currentParticipant.token
    }
  );

  if (error) {
    quizContent.innerHTML =
      `<p>Unable to load quiz: ${escapeHTML(error.message)}</p>`;

    quizActive = false;

    await exitFullscreen();
    return;
  }

  currentQuestions = data || [];

  if (currentQuestions.length === 0) {
    quizContent.innerHTML = "<p>No questions available.</p>";

    quizActive = false;

    await exitFullscreen();
    return;
  }

  currentQuestions.forEach(question => {
    participantAnswers[question.id] = -1;
  });

  quizReady = true;

  if (pendingExitSubmission) {
    await forceSubmitQuiz();
    return;
  }

  renderCurrentQuestion();
}


// =========================================
// QUESTION TIMER
// =========================================

function getQuestionTime(question) {
  const seconds = Number(question.timer_seconds);

  return Number.isFinite(seconds) && seconds >= 1
    ? Math.floor(seconds)
    : 30;
}

function stopQuestionTimer() {
  if (questionTimer) {
    clearInterval(questionTimer);
    questionTimer = null;
  }
}

function startQuestionTimer() {
  stopQuestionTimer();

  const question = currentQuestions[currentQuestionIndex];

  if (!question) return;

  const totalSeconds = getQuestionTime(question);

  questionDeadline = Date.now() + totalSeconds * 1000;

  updateTimerDisplay();

  questionTimer = setInterval(() => {
    if (!quizActive || quizSubmitting) {
      stopQuestionTimer();
      return;
    }

    updateTimerDisplay();

    const remaining = Math.ceil(
      (questionDeadline - Date.now()) / 1000
    );

    if (remaining <= 0) {
      stopQuestionTimer();
      moveToNextQuestion();
    }

  }, 200);
}

function updateTimerDisplay() {
  const timerElement = document.getElementById("question-timer");

  if (!timerElement || !questionDeadline) return;

  const remaining = Math.max(
    0,
    Math.ceil((questionDeadline - Date.now()) / 1000)
  );

  const minutes = String(Math.floor(remaining / 60)).padStart(2, "0");
  const seconds = String(remaining % 60).padStart(2, "0");

  timerElement.textContent = `${minutes}:${seconds}`;

  timerElement.style.color =
    remaining <= 5 ? "#ef4444" : "#22c55e";
}


// =========================================
// IMAGE HTML HELPERS
// =========================================

function renderQuestionImage(imageUrl) {
  const src = safeImageSrc(imageUrl);

  if (!src) return "";

  return `
    <div class="quiz-question-image">
      <img
        src="${src}"
        alt="Question image"
        loading="eager"
        style="
          display:block;
          max-width:100%;
          max-height:320px;
          width:auto;
          height:auto;
          object-fit:contain;
          margin:16px auto;
          border-radius:12px;
        "
      >
    </div>
  `;
}

function renderOptionImage(imageUrl) {
  const src = safeImageSrc(imageUrl);

  if (!src) return "";

  return `
    <img
      src="${src}"
      alt="Option image"
      loading="eager"
      style="
        display:block;
        max-width:100%;
        max-height:180px;
        width:auto;
        height:auto;
        object-fit:contain;
        margin:12px auto 4px;
        border-radius:8px;
      "
    >
  `;
}


// =========================================
// RENDER ONE QUESTION
// =========================================

function renderCurrentQuestion() {
  if (!quizActive || quizSubmitting) return;

  const question = currentQuestions[currentQuestionIndex];

  if (!question) {
    finishQuiz();
    return;
  }

  const total = currentQuestions.length;
  const selectedAnswer = participantAnswers[question.id];

  const options = Array.isArray(question.options)
    ? question.options
    : [];

  const optionImages = Array.isArray(question.option_image_urls)
    ? question.option_image_urls
    : [];

  quizContent.innerHTML = `
    <div class="event-card">

      <div style="
        display:flex;
        justify-content:space-between;
        align-items:center;
        gap:12px;
      ">

        <p>
          Question ${currentQuestionIndex + 1} of ${total}
        </p>

        <h2 id="question-timer" style="color:#22c55e;">
          Loading...
        </h2>

      </div>

      <h3>
        Q${currentQuestionIndex + 1}.
        ${escapeHTML(question.question_text || "")}
      </h3>

      ${renderQuestionImage(question.question_image_url)}

      <p>
        ${escapeHTML(question.points)} points
      </p>

      <div class="quiz-options">

        ${options.map((option, index) => `
          <label style="
            display:block;
            margin:12px 0;
            padding:14px;
            border:1px solid #475569;
            border-radius:10px;
            color:#cbd5e1;
            cursor:pointer;
          ">

            <div style="
              display:flex;
              align-items:flex-start;
              gap:10px;
            ">

              <input
                type="radio"
                name="current-answer"
                value="${index}"
                ${selectedAnswer === index ? "checked" : ""}
                style="margin-top:5px;"
              >

              <span>
                ${escapeHTML(option || "")}
              </span>

            </div>

            ${renderOptionImage(optionImages[index])}

          </label>
        `).join("")}

      </div>

      <button
        class="primary-btn"
        id="next-question-btn"
        type="button"
      >
        ${
          currentQuestionIndex === total - 1
            ? "Finish Quiz"
            : "Next Question"
        }
      </button>

    </div>
  `;

  document.querySelectorAll(
    'input[name="current-answer"]'
  ).forEach(input => {
    input.addEventListener("change", () => {
      participantAnswers[question.id] = Number(input.value);
    });
  });

  document.getElementById("next-question-btn")
    .addEventListener("click", moveToNextQuestion);

  startQuestionTimer();
}


// =========================================
// NEXT QUESTION
// =========================================

async function moveToNextQuestion() {
  if (!quizActive || quizSubmitting || questionChanging) return;

  questionChanging = true;
  stopQuestionTimer();

  const question = currentQuestions[currentQuestionIndex];

  if (question && participantAnswers[question.id] === undefined) {
    participantAnswers[question.id] = -1;
  }

  if (currentQuestionIndex < currentQuestions.length - 1) {
    currentQuestionIndex++;
    questionChanging = false;

    renderCurrentQuestion();
    return;
  }

  questionChanging = false;

  await finishQuiz();
}


// =========================================
// COLLECT ALL ANSWERS
// =========================================

function collectAnswers() {
  return currentQuestions.map(question => ({
    question_id: question.id,
    answer_index: participantAnswers[question.id] ?? -1
  }));
}


// =========================================
// FINISH QUIZ
// =========================================

async function finishQuiz() {
  if (!quizActive || quizSubmitting) return;

  stopQuestionTimer();
  quizSubmitting = true;

  quizContent.innerHTML = `
    <div class="event-card">
      <h3>Submitting your quiz...</h3>
      <p>Please wait.</p>
    </div>
  `;

  await sendQuizSubmission(collectAnswers(), false);
}


// =========================================
// MANUAL SUBMISSION
// =========================================

async function submitQuiz(event) {
  event.preventDefault();
  await finishQuiz();
}


// =========================================
// FULLSCREEN EXIT DETECTION
// =========================================

document.addEventListener("fullscreenchange", () => {
  if (
    quizActive &&
    !document.fullscreenElement &&
    !quizSubmitting &&
    !fullscreenExitHandled
  ) {
    fullscreenExitHandled = true;
    pendingExitSubmission = true;

    forceSubmitQuiz();
  }
});


// =========================================
// AUTOMATIC FULLSCREEN SUBMISSION
// =========================================

async function forceSubmitQuiz() {
  if (!currentParticipant || !quizActive || quizSubmitting) return;

  stopQuestionTimer();

  if (!quizReady) {
    pendingExitSubmission = true;

    quizContent.innerHTML =
      "<p>Fullscreen exited. Preparing automatic submission...</p>";

    return;
  }

  pendingExitSubmission = false;
  quizSubmitting = true;

  quizContent.innerHTML = `
    <div class="event-card">
      <h3>Fullscreen exited!</h3>
      <p>Submitting your quiz automatically...</p>
    </div>
  `;

  await sendQuizSubmission(collectAnswers(), true);
}


// =========================================
// SEND ANSWERS TO SUPABASE
// =========================================

async function sendQuizSubmission(answers, automatic) {
  if (!currentParticipant) return;

  const { data, error } = await db.rpc(
    "submit_event_quiz",
    {
      p_event_id: currentParticipant.eventId,
      p_participant_id: currentParticipant.participantId,
      p_token: currentParticipant.token,
      p_answers: answers
    }
  );

  if (error) {
    quizSubmitting = false;

    quizContent.innerHTML = `
      <div class="event-card">
        <h3>Submission failed</h3>
        <p>${escapeHTML(error.message)}</p>

        <button class="primary-btn" id="retry-submit-btn">
          Retry Submission
        </button>
      </div>
    `;

    document.getElementById("retry-submit-btn")
      .addEventListener("click", async () => {
        quizSubmitting = true;
        quizActive = true;

        await sendQuizSubmission(answers, automatic);
      });

    return;
  }

  showSubmissionResult(data);
}


// =========================================
// SHOW RESULT
// =========================================

function showSubmissionResult(data) {
  stopQuestionTimer();

  quizActive = false;
  quizReady = false;
  quizSubmitting = false;
  pendingExitSubmission = false;
  questionChanging = false;

  quizContent.innerHTML = `
    <div class="event-card">

      <h3>Quiz submitted successfully!</h3>

      <h2>
        Your Score:
        ${escapeHTML(data.score)}
        /
        ${escapeHTML(data.total_points)}
      </h2>

      <p>Your answers have been saved.</p>

    </div>
  `;

  currentParticipant = null;
  currentQuestions = [];
  participantAnswers = {};

  exitFullscreen();
}


// =========================================
// EXIT FULLSCREEN
// =========================================

async function exitFullscreen() {
  if (document.fullscreenElement) {
    try {
      await document.exitFullscreen();
    } catch (error) {
      console.error("Could not exit fullscreen:", error);
    }
  }
}


// =========================================
// PUBLIC TOURNAMENTS
// =========================================

async function loadPublicTournaments() {
  if (!tournamentList) return;

  tournamentList.innerHTML =
    '<div class="loading-card">Loading tournaments...</div>';

  const { data, error } = await db
    .from("tournaments")
    .select("*")
    .eq("is_published", true)
    .order("start_at", { ascending: true });

  if (error) {
    tournamentList.innerHTML = `
      <div class="loading-card">
        Unable to load tournaments: ${escapeHTML(error.message)}
      </div>
    `;
    return;
  }

  if (!data || data.length === 0) {
    tournamentList.innerHTML =
      '<div class="loading-card">No tournaments announced yet. Check back later!</div>';

    return;
  }

  renderPublicTournaments(data);
}


// =========================================
// TOURNAMENT PRIZE DISPLAY
// =========================================

function renderTournamentPrizes(tournament) {
  const prizes = [
    {
      label: "First Prize",
      value: tournament.first_prize
    },
    {
      label: "Second Prize",
      value: tournament.second_prize
    },
    {
      label: "Third Prize",
      value: tournament.third_prize
    }
  ];

  const availablePrizes = prizes.filter(
    prize => prize.value && String(prize.value).trim()
  );

  if (!availablePrizes.length) {
    return `
      <div class="tournament-prizes">
        <p>Prize details will be announced soon.</p>
      </div>
    `;
  }

  return `
    <div class="tournament-prizes">
      <h4>Prizes</h4>

      ${availablePrizes.map(prize => `
        <p>
          <strong>${escapeHTML(prize.label)}:</strong>
          ${escapeHTML(prize.value)}
        </p>
      `).join("")}

    </div>
  `;
}


// =========================================
// RENDER PUBLIC TOURNAMENTS
// =========================================

function renderPublicTournaments(tournaments) {
  if (!tournamentList) return;

  tournamentList.innerHTML = tournaments.map(tournament => {

    const canRegister =
      tournament.registration_open === true &&
      ["upcoming", "live"].includes(tournament.status);

    let registrationHTML = "";

    if (canRegister) {
      registrationHTML = `
        <div class="tournament-registration">

          <h4>Register for Tournament</h4>

          <form
            class="tournament-register-form"
            data-tournament-id="${escapeHTML(tournament.id)}"
          >

            <input
              type="text"
              name="playerName"
              minlength="2"
              maxlength="60"
              placeholder="Your name"
              required
            >

            <input
              type="text"
              name="gamePlayerId"
              minlength="1"
              maxlength="100"
              placeholder="Game username / player ID"
              required
            >

            <button type="submit" class="primary-btn">
              Register Now
            </button>

          </form>

          <p
            class="tournament-register-message"
            role="status"
          ></p>

        </div>
      `;
    } else {
      registrationHTML = `
        <p class="tournament-registration-closed">
          ${
            tournament.status === "completed"
              ? "This tournament has been completed."
              : "Registration is currently closed."
          }
        </p>
      `;
    }

    return `
      <article class="tournament-card event-card">

        <span class="tournament-status">
          ${escapeHTML((tournament.status || "upcoming").toUpperCase())}
        </span>

        <span class="game-name">
          ${escapeHTML(tournament.game_name)}
        </span>

        <h3>${escapeHTML(tournament.title)}</h3>

        <p>${escapeHTML(tournament.description || "")}</p>

        ${
          tournament.rules
          ? `
            <details class="tournament-rules">
              <summary>View Tournament Rules</summary>
              <p>${escapeHTML(tournament.rules)}</p>
            </details>
          `
          : ""
        }

        <div class="tournament-dates">
          <p>
            <strong>Starts:</strong>
            ${escapeHTML(formatDate(tournament.start_at))}
          </p>

          <p>
            <strong>Ends:</strong>
            ${escapeHTML(formatDate(tournament.end_at))}
          </p>
        </div>

        ${renderTournamentPrizes(tournament)}

        ${registrationHTML}

      </article>
    `;
  }).join("");
}


// =========================================
// TOURNAMENT REGISTRATION
// =========================================

if (tournamentList) {
  tournamentList.addEventListener("submit", async event => {
    const form = event.target.closest(".tournament-register-form");

    if (!form) return;

    event.preventDefault();

    const tournamentId = form.dataset.tournamentId;

    const playerName =
      form.elements.playerName.value.trim();

    const gamePlayerId =
      form.elements.gamePlayerId.value.trim();

    const button = form.querySelector('button[type="submit"]');

    const message = form.parentElement.querySelector(
      ".tournament-register-message"
    );

    if (!playerName || playerName.length < 2) {
      message.textContent = "Please enter a valid player name.";
      return;
    }

    if (!gamePlayerId) {
      message.textContent = "Please enter your game username or ID.";
      return;
    }

    button.disabled = true;
    button.textContent = "Registering...";

    message.textContent = "Submitting your registration...";

    try {
      const { error } = await db
        .from("tournament_registrations")
        .insert({
          tournament_id: tournamentId,
          player_name: playerName,
          game_player_id: gamePlayerId
        });

      if (error) {
        if (error.code === "23505") {
          throw new Error(
            "This Game ID is already registered for this tournament."
          );
        }

        throw error;
      }

      form.reset();

      message.textContent =
        "Registration successful! Your details have been submitted.";

      message.style.color = "#22c55e";

    } catch (error) {
      message.textContent =
        error.message || "Registration failed. Please try again.";

      message.style.color = "#ef4444";

    } finally {
      button.disabled = false;
      button.textContent = "Register Now";
    }
  });
}


// =========================================
// PUBLIC TOURNAMENT RESULTS
// =========================================

async function loadPublicTournamentResults() {
  if (!tournamentResultsList) return;

  tournamentResultsList.innerHTML =
    '<div class="loading-card">Loading tournament results...</div>';

  const [
    tournamentsResult,
    resultsResult
  ] = await Promise.all([

    db
      .from("tournaments")
      .select("id,title,game_name,first_prize,second_prize,third_prize")
      .eq("is_published", true),

    db
      .from("tournament_results")
      .select("id,tournament_id,player_name,game_player_id,points,rank,remarks")
      .eq("is_published", true)
      .order("points", { ascending: false })

  ]);

  if (tournamentsResult.error) {
    tournamentResultsList.innerHTML = `
      <div class="loading-card">
        Unable to load tournaments: ${escapeHTML(tournamentsResult.error.message)}
      </div>
    `;
    return;
  }

  if (resultsResult.error) {
    tournamentResultsList.innerHTML = `
      <div class="loading-card">
        Unable to load results: ${escapeHTML(resultsResult.error.message)}
      </div>
    `;
    return;
  }

  const tournaments = tournamentsResult.data || [];
  const results = resultsResult.data || [];

  const tournamentMap = new Map(
    tournaments.map(item => [item.id, item])
  );

  const visibleResults = results.filter(
    result => tournamentMap.has(result.tournament_id)
  );

  if (!visibleResults.length) {
    tournamentResultsList.innerHTML = `
      <div class="loading-card">
        Tournament results have not been published yet.
      </div>
    `;
    return;
  }

  const groupedResults = new Map();

  visibleResults.forEach(result => {
    if (!groupedResults.has(result.tournament_id)) {
      groupedResults.set(result.tournament_id, []);
    }

    groupedResults.get(result.tournament_id).push(result);
  });

  const sortedTournamentIds = [...groupedResults.keys()];

  tournamentResultsList.innerHTML = sortedTournamentIds.map(id => {
    const tournament = tournamentMap.get(id);
    const players = groupedResults.get(id);

    players.sort((a, b) => {
      if (a.rank !== null && b.rank !== null) {
        return a.rank - b.rank;
      }

      if (a.rank !== null) return -1;
      if (b.rank !== null) return 1;

      return Number(b.points) - Number(a.points);
    });

    return `
      <article class="result-card event-card">

        <span class="tournament-status">OFFICIAL RESULTS</span>

        <span class="game-name">
          ${escapeHTML(tournament.game_name)}
        </span>

        <h3>${escapeHTML(tournament.title)}</h3>

        <div class="tournament-prizes">
          <p>
            <strong>First Prize:</strong>
            ${escapeHTML(tournament.first_prize || "Not announced")}
          </p>

          <p>
            <strong>Second Prize:</strong>
            ${escapeHTML(tournament.second_prize || "Not announced")}
          </p>

          <p>
            <strong>Third Prize:</strong>
            ${escapeHTML(tournament.third_prize || "Not announced")}
          </p>
        </div>

        <div class="public-leaderboard">

          <h4>Leaderboard</h4>

          ${players.map((player, index) => `
            <div class="leaderboard-row">

              <span class="leaderboard-rank">
                ${player.rank ? `#${escapeHTML(player.rank)}` : `#${index + 1}`}
              </span>

              <div class="leaderboard-player">
                <strong>${escapeHTML(player.player_name)}</strong>

                <small>
                  ${escapeHTML(player.game_player_id)}
                </small>
              </div>

              <strong class="leaderboard-points">
                ${escapeHTML(player.points)} pts
              </strong>

            </div>
          `).join("")}

        </div>

      </article>
    `;
  }).join("");
}


// =========================================
// INITIALIZE PUBLIC WEBSITE
// =========================================

window.loadEvents = loadEvents;
window.loadPublicTournaments = loadPublicTournaments;
window.loadPublicTournamentResults = loadPublicTournamentResults;

if (eventList) {
  loadEvents();
}

if (tournamentList) {
  loadPublicTournaments();
}

if (tournamentResultsList) {
  loadPublicTournamentResults();
}
