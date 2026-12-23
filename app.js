
const eventList = document.getElementById("event-list");
const quizArea = document.getElementById("quiz-area");
const quizContent = document.getElementById("quiz-content");

let currentParticipant = null;
let currentQuestions = [];
let quizActive = false;
let quizSubmitting = false;
let fullscreenExitHandled = false;

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function formatDate(value) {
  if (!value) return "Not specified";
  return new Date(value).toLocaleString();
}

async function loadEvents() {
  if (!eventList) return;

  eventList.innerHTML = '<div class="loading-card">Loading events...</div>';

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
      <span class="event-status">${escapeHTML(event.status.toUpperCase())}</span>
      <h3>${escapeHTML(event.title)}</h3>
      <p>${escapeHTML(event.description)}</p>
      <p><strong>Prize:</strong> ${escapeHTML(event.prize || "Not announced")}</p>
      <p><strong>Starts:</strong> ${escapeHTML(formatDate(event.start_at))}</p>
      <p><strong>Ends:</strong> ${escapeHTML(formatDate(event.end_at))}</p>

      ${
        event.status === "open"
        ? `
          <form class="join-form" data-event-id="${escapeHTML(event.id)}">
            <input name="participantName"
              type="text" minlength="2" maxlength="60"
              placeholder="Your name" required>
            <input name="eventCode"
              type="text" maxlength="40"
              placeholder="Event code" required>
            <button class="primary-btn" type="submit">Join Event</button>
          </form>
        `
        : `<p>This event is not accepting participants right now.</p>`
      }
    </article>
  `).join("");

  document.querySelectorAll(".join-form").forEach(form => {
    form.addEventListener("submit", joinEvent);
  });
}

// JOIN EVENT + FULLSCREEN

async function joinEvent(event) {
  event.preventDefault();

  if (quizActive || currentParticipant) {
    alert("A quiz session is already active.");
    return;
  }

  const form = event.currentTarget;
  const name = form.elements.participantName.value.trim();
  const code = form.elements.eventCode.value.trim();

  const button = form.querySelector("button");
  button.disabled = true;
  button.textContent = "Requesting Fullscreen...";

  // Browser fullscreen permission must be requested
  // directly from the participant's Join Event click.
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
    }

    if (!document.fullscreenElement) {
      throw new Error("Fullscreen permission was not granted.");
    }
  } catch (error) {
    button.disabled = false;
    button.textContent = "Join Event";

    alert(
      "Fullscreen is required to join this quiz. Please allow fullscreen and try again."
    );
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

    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
    }

    alert(error.message);
    return;
  }

  currentParticipant = {
    eventId: data.event_id,
    participantId: data.participant_id,
    token: data.participant_token,
    eventTitle: data.event_title
  };

  quizActive = true;
  quizSubmitting = false;
  fullscreenExitHandled = false;

  await showQuiz();
}

// FULLSCREEN EXIT DETECTION

document.addEventListener("fullscreenchange", async () => {
  if (
    !quizActive ||
    quizSubmitting ||
    fullscreenExitHandled ||
    document.fullscreenElement
  ) {
    return;
  }

  fullscreenExitHandled = true;

  await forceSubmitQuiz(
    "Fullscreen exited. Your quiz has been submitted."
  );
});

// SUBMIT QUIZ AUTOMATICALLY ON FULLSCREEN EXIT

async function forceSubmitQuiz(message) {
  if (!currentParticipant || quizSubmitting) return;

  quizSubmitting = true;

  const answers = currentQuestions.map(question => ({
    question_id: question.id,
    answer_index: -1
  }));

  quizContent.innerHTML = `
    <div class="event-card">
      <h3>Submitting quiz...</h3>
      <p>${escapeHTML(message)}</p>
    </div>
  `;

  const { data, error } = await db.rpc("submit_event_quiz", {
    p_event_id: currentParticipant.eventId,
    p_participant_id: currentParticipant.participantId,
    p_token: currentParticipant.token,
    p_answers: answers
  });

  if (error) {
    quizSubmitting = false;

    quizContent.innerHTML = `
      <div class="event-card">
        <h3>Submission could not be confirmed.</h3>
        <p>${escapeHTML(error.message)}</p>
        <p>Please contact the event admin. Do not assume your score was saved.</p>
      </div>
    `;
    return;
  }

  showSubmissionResult(data, message);
}

// LOAD QUIZ

async function showQuiz() {
  if (!currentParticipant) return;

  quizArea.classList.remove("hidden");
  quizContent.innerHTML = "<p>Loading questions...</p>";

  document.getElementById("quiz-title").textContent =
    currentParticipant.eventTitle;

  quizArea.scrollIntoView({ behavior: "smooth" });

  const { data, error } = await db.rpc("get_event_questions", {
    p_event_id: currentParticipant.eventId,
    p_participant_id: currentParticipant.participantId,
    p_token: currentParticipant.token
  });

  if (error) {
    quizContent.innerHTML =
      `<p>${escapeHTML(error.message)}</p>`;
    return;
  }

  currentQuestions = data || [];

  if (currentQuestions.length === 0) {
    quizContent.innerHTML = "<p>No questions have been added yet.</p>";
    return;
  }

  quizContent.innerHTML = `
    <form id="quiz-form">
      ${currentQuestions.map((question, index) => `
        <div class="event-card">
          <h3>Q${index + 1}. ${escapeHTML(question.question_text)}</h3>
          <p>${escapeHTML(question.points)} points</p>

          ${(question.options || []).map((option, optionIndex) => `
            <label style="display:block;margin:12px 0;color:#cbd5e1;">
              <input
                type="radio"
                name="question_${escapeHTML(question.id)}"
                value="${optionIndex}"
                required
              >
              ${escapeHTML(option)}
            </label>
          `).join("")}
        </div>
      `).join("")}

      <button class="primary-btn" type="submit">Submit Quiz</button>
    </form>
  `;

  document.getElementById("quiz-form")
    .addEventListener("submit", submitQuiz);
}

// SHOW RESULT

function showSubmissionResult(data, message) {
  quizContent.innerHTML = `
    <div class="event-card">
      <h3>Quiz submitted successfully!</h3>
      <h2>Your Score: ${escapeHTML(data.score)} / ${escapeHTML(data.total_points)}</h2>
      <p>Your answers have been saved.</p>
      <p>${escapeHTML(message)}</p>
    </div>
  `;

  quizActive = false;
  quizSubmitting = false;
  currentParticipant = null;
  currentQuestions = [];

  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }
}

// NORMAL QUIZ SUBMISSION

async function submitQuiz(event) {
  event.preventDefault();

  if (!currentParticipant || quizSubmitting) return;

  const form = event.currentTarget;

  const answers = currentQuestions.map(question => {
    const selected = form.querySelector(
      `input[name="question_${question.id}"]:checked`
    );

    return {
      question_id: question.id,
      answer_index: selected ? Number(selected.value) : -1
    };
  });

  quizSubmitting = true;

  const button = form.querySelector("button");
  button.disabled = true;
  button.textContent = "Submitting...";

  const { data, error } = await db.rpc("submit_event_quiz", {
    p_event_id: currentParticipant.eventId,
    p_participant_id: currentParticipant.participantId,
    p_token: currentParticipant.token,
    p_answers: answers
  });

  if (error) {
    quizSubmitting = false;
    button.disabled = false;
    button.textContent = "Submit Quiz";

    alert(error.message);
    return;
  }

  showSubmissionResult(data, "Your answers have been saved.");
}

window.loadEvents = loadEvents;

if (eventList) {
  loadEvents();
}
