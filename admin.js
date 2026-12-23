
const loginSection = document.getElementById("login-section");
const dashboard = document.getElementById("dashboard");

const loginForm = document.getElementById("admin-login");
const logoutButton = document.getElementById("logout-btn");

const eventList = document.getElementById("admin-event-list");
const createEventForm = document.getElementById("create-event-form");
const questionForm = document.getElementById("add-question-form");

const resultsEvent = document.getElementById("results-event");

let adminEvents = [];

function safe(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function showMessage(id, message, isError = false) {
  const element = document.getElementById(id);
  if (!element) return;

  element.textContent = message;
  element.style.color = isError ? "#ff7777" : "#24c8e8";
}

function setLoggedIn(user) {
  loginSection.classList.add("hidden");
  dashboard.classList.remove("hidden");

  document.getElementById("admin-user-email").textContent =
    user.email || "Admin";

  loadAdminEvents();
}

function setLoggedOut() {
  dashboard.classList.add("hidden");
  loginSection.classList.remove("hidden");
  adminEvents = [];
}

async function checkAdmin() {
  const { data: sessionData } = await db.auth.getSession();
  const user = sessionData.session?.user;

  if (!user) {
    setLoggedOut();
    return;
  }

  const { data, error } = await db
    .from("admin_users")
    .select("user_id")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error || !data) {
    await db.auth.signOut();
    setLoggedOut();

    showMessage(
      "login-message",
      "This account does not have EventX admin permission.",
      true
    );
    return;
  }

  setLoggedIn(user);
}


// ADMIN LOGIN

loginForm.addEventListener("submit", async event => {
  event.preventDefault();

  const email = document.getElementById("admin-email").value.trim();
  const password = document.getElementById("admin-password").value;

  showMessage("login-message", "Logging in...");

  const { data, error } = await db.auth.signInWithPassword({
    email,
    password
  });

  if (error) {
    showMessage("login-message", error.message, true);
    return;
  }

  const { data: admin, error: adminError } = await db
    .from("admin_users")
    .select("user_id")
    .eq("user_id", data.user.id)
    .maybeSingle();

  if (adminError || !admin) {
    await db.auth.signOut();

    showMessage(
      "login-message",
      "You are not registered as an EventX admin.",
      true
    );
    return;
  }

  showMessage("login-message", "Login successful.");
  setLoggedIn(data.user);
});


// ADMIN LOGOUT

logoutButton.addEventListener("click", async () => {
  const { error } = await db.auth.signOut();

  if (error) {
    alert(error.message);
    return;
  }

  setLoggedOut();
});


// LOAD EVENTS

async function loadAdminEvents() {
  eventList.innerHTML =
    '<div class="loading-card">Loading events...</div>';

  const { data, error } = await db
    .from("events")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    eventList.innerHTML =
      `<div class="loading-card">${safe(error.message)}</div>`;
    return;
  }

  adminEvents = data || [];

  if (!adminEvents.length) {
    eventList.innerHTML =
      '<div class="loading-card">No events created yet.</div>';
  } else {
    eventList.innerHTML = adminEvents.map(event => `
      <article class="event-card">

        <span class="event-status">
          ${safe(event.status.toUpperCase())}
        </span>

        <h3>${safe(event.title)}</h3>
        <p>${safe(event.description)}</p>

        <p><strong>Event Code:</strong> ${safe(event.event_code)}</p>
        <p><strong>Prize:</strong> ${safe(event.prize || "Not announced")}</p>
        <p><strong>Start:</strong> ${safe(event.start_at || "Not set")}</p>
        <p><strong>End:</strong> ${safe(event.end_at || "Not set")}</p>

        ${
          event.status === "open"
          ? `<button class="secondary-btn"
              data-event-action="closed"
              data-event-id="${safe(event.id)}">
              CLOSE EVENT
            </button>`
          : `<button class="primary-btn"
              data-event-action="open"
              data-event-id="${safe(event.id)}">
              OPEN EVENT
            </button>`
        }

        <button class="secondary-btn"
          data-delete-event="true"
          data-event-id="${safe(event.id)}"
          style="background:#b42323; margin-top:10px;">
          DELETE EVENT
        </button>

      </article>
    `).join("");
  }

  updateEventSelects();
}


function updateEventSelects() {
  const options = adminEvents.map(event => `
    <option value="${safe(event.id)}">${safe(event.title)}</option>
  `).join("");

  document.getElementById("question-event").innerHTML =
    '<option value="">Select an event</option>' + options;

  resultsEvent.innerHTML =
    '<option value="">Select an event</option>' + options;
}


// CREATE EVENT

createEventForm.addEventListener("submit", async event => {
  event.preventDefault();

  const title = document.getElementById("event-title").value.trim();

  const description =
    document.getElementById("event-description").value.trim();

  const prize =
    document.getElementById("event-prize").value.trim();

  const eventCode =
    document.getElementById("event-code").value.trim().toUpperCase();

  const startValue = document.getElementById("event-start").value;
  const endValue = document.getElementById("event-end").value;

  const startAt = new Date(startValue);
  const endAt = new Date(endValue);

  if (
    !startValue ||
    !endValue ||
    Number.isNaN(startAt.getTime()) ||
    Number.isNaN(endAt.getTime()) ||
    endAt <= startAt
  ) {
    showMessage(
      "create-event-message",
      "Please select valid start and end times.",
      true
    );
    return;
  }

  if (!/^[A-Z0-9_-]{3,40}$/.test(eventCode)) {
    showMessage(
      "create-event-message",
      "Event code must be 3-40 characters using letters, numbers, _ or -.",
      true
    );
    return;
  }

  showMessage("create-event-message", "Creating event...");

  const { error } = await db
    .from("events")
    .insert({
      title,
      description,
      prize,
      event_code: eventCode,
      status: "upcoming",
      start_at: startAt.toISOString(),
      end_at: endAt.toISOString()
    });

  if (error) {
    showMessage("create-event-message", error.message, true);
    return;
  }

  showMessage("create-event-message", "Event created successfully!");

  createEventForm.reset();

  await loadAdminEvents();
});


// OPEN / CLOSE / DELETE EVENTS

eventList.addEventListener("click", async event => {

  const deleteButton = event.target.closest("[data-delete-event]");
  const actionButton = event.target.closest("[data-event-action]");


  // DELETE EVENT

  if (deleteButton) {

    const eventId = deleteButton.dataset.eventId;

    const selectedEvent = adminEvents.find(
      item => String(item.id) === String(eventId)
    );

    if (!selectedEvent) {
      showMessage("event-action-message", "Event not found.", true);
      return;
    }

    const confirmed = confirm(
      `WARNING: Permanently delete "${selectedEvent.title}"?\n\n` +
      "All questions, participants and submissions of this event " +
      "will also be deleted.\n\nThis action cannot be undone."
    );

    if (!confirmed) return;

    deleteButton.disabled = true;
    deleteButton.textContent = "DELETING...";

    const { data, error } = await db
      .from("events")
      .delete()
      .eq("id", eventId)
      .select("id");

    if (error) {
      deleteButton.disabled = false;
      deleteButton.textContent = "DELETE EVENT";

      showMessage(
        "event-action-message",
        error.message,
        true
      );
      return;
    }

    if (!data || data.length === 0) {
      deleteButton.disabled = false;
      deleteButton.textContent = "DELETE EVENT";

      showMessage(
        "event-action-message",
        "Event was not deleted. Check admin DELETE permission in Supabase.",
        true
      );
      return;
    }

    showMessage(
      "event-action-message",
      "Event and its related data deleted successfully!"
    );

    await loadAdminEvents();

    return;
  }


  // OPEN / CLOSE EVENT

  if (!actionButton) return;

  const eventId = actionButton.dataset.eventId;
  const newStatus = actionButton.dataset.eventAction;

  if (!confirm(`Are you sure you want to ${newStatus} this event?`)) {
    return;
  }

  actionButton.disabled = true;

  const { error } = await db
    .from("events")
    .update({ status: newStatus })
    .eq("id", eventId);

  if (error) {
    actionButton.disabled = false;

    showMessage(
      "event-action-message",
      error.message,
      true
    );
    return;
  }

  showMessage(
    "event-action-message",
    newStatus === "closed"
      ? "Event closed successfully. Public status will show EXPIRED."
      : "Event opened successfully."
  );

  await loadAdminEvents();
});


// ADD QUESTIONS WITH TIMER

questionForm.addEventListener("submit", async event => {
  event.preventDefault();

  const eventId =
    document.getElementById("question-event").value;

  const questionText =
    document.getElementById("question-text").value.trim();

  const options = [0, 1, 2, 3].map(index =>
    document.getElementById(`option-${index}`).value.trim()
  );

  const correctAnswer = Number(
    document.getElementById("correct-answer").value
  );

  const points = Number(
    document.getElementById("question-points").value
  );

  const timerInput = document.getElementById("question-timer");

  const timerSeconds = Number(timerInput?.value || 30);

  if (!eventId) {
    showMessage("question-message", "Select an event first.", true);
    return;
  }

  if (!questionText) {
    showMessage("question-message", "Enter question text.", true);
    return;
  }

  if (options.some(option => !option)) {
    showMessage("question-message", "Fill all four options.", true);
    return;
  }

  if (
    !Number.isInteger(correctAnswer) ||
    correctAnswer < 0 ||
    correctAnswer > 3
  ) {
    showMessage("question-message", "Select a valid correct answer.", true);
    return;
  }

  if (!Number.isInteger(points) || points < 1 || points > 100) {
    showMessage("question-message", "Points must be between 1 and 100.", true);
    return;
  }

  if (
    !Number.isInteger(timerSeconds) ||
    timerSeconds < 5 ||
    timerSeconds > 600
  ) {
    showMessage(
      "question-message",
      "Question timer must be between 5 and 600 seconds.",
      true
    );
    return;
  }

  showMessage("question-message", "Adding question...");

  const { error } = await db
    .from("questions")
    .insert({
      event_id: eventId,
      question_text: questionText,
      options,
      correct_answer: correctAnswer,
      points,
      timer_seconds: timerSeconds
    });

  if (error) {
    showMessage("question-message", error.message, true);
    return;
  }

  showMessage("question-message", "Question added successfully!");

  questionForm.reset();

  document.getElementById("question-points").value = 1;

  if (timerInput) {
    timerInput.value = 30;
  }
});


// RESULTS AND QUESTION ANALYTICS

resultsEvent.addEventListener("change", async () => {

  const eventId = resultsEvent.value;

  const participantBox =
    document.getElementById("participant-results");

  const summaryBox =
    document.getElementById("results-summary");

  const analyticsBox =
    document.getElementById("question-analytics-list");

  if (!eventId) {
    participantBox.innerHTML =
      '<div class="loading-card">Select an event.</div>';

    summaryBox.innerHTML = "";

    analyticsBox.innerHTML =
      '<div class="loading-card">Select an event.</div>';

    return;
  }

  participantBox.innerHTML =
    '<div class="loading-card">Loading results...</div>';

  analyticsBox.innerHTML =
    '<div class="loading-card">Loading analytics...</div>';

  const [
    participantsResult,
    submissionsResult,
    questionsResult
  ] = await Promise.all([

    db.from("participants")
      .select("id,name,score,joined_at")
      .eq("event_id", eventId),

    db.from("submissions")
      .select("participant_id,answers,score,submitted_at")
      .eq("event_id", eventId),

    db.from("questions")
      .select("id,question_text,options,correct_answer,points")
      .eq("event_id", eventId)

  ]);

  const errors = [
    participantsResult.error,
    submissionsResult.error,
    questionsResult.error
  ].filter(Boolean);

  if (errors.length) {

    participantBox.innerHTML =
      `<div class="loading-card">${safe(errors[0].message)}</div>`;

    analyticsBox.innerHTML =
      `<div class="loading-card">${safe(errors[0].message)}</div>`;

    return;
  }

  const participants = participantsResult.data || [];
  const submissions = submissionsResult.data || [];
  const questions = questionsResult.data || [];

  const submissionMap = new Map(
    submissions.map(item => [item.participant_id, item])
  );

  const leaderboard = participants.map(person => {

    const submission = submissionMap.get(person.id);

    const answers = Array.isArray(submission?.answers)
      ? submission.answers
      : [];

    let correct = 0;
    let wrong = 0;
    let unanswered = 0;

    questions.forEach(question => {

      const answer = answers.find(
        item => item.question_id === question.id
      );

      if (
        !answer ||
        !Number.isInteger(answer.answer_index) ||
        answer.answer_index < 0
      ) {
        unanswered++;
      } else if (answer.answer_index === question.correct_answer) {
        correct++;
      } else {
        wrong++;
      }

    });

    return {
      ...person,
      score: submission ? submission.score : 0,
      correct,
      wrong,
      unanswered,
      submitted: Boolean(submission)
    };

  }).sort((a, b) => b.score - a.score);

  summaryBox.innerHTML = `
    <article class="event-card">
      <h3>${participants.length}</h3>
      <p>Total Participants</p>
    </article>

    <article class="event-card">
      <h3>${submissions.length}</h3>
      <p>Submitted Quizzes</p>
    </article>

    <article class="event-card">
      <h3>${questions.length}</h3>
      <p>Total Questions</p>
    </article>
  `;

  if (!leaderboard.length) {

    participantBox.innerHTML =
      '<div class="loading-card">No participants yet.</div>';

  } else {

    participantBox.innerHTML = leaderboard.map((person, index) => `
      <article class="event-card">

        <span class="event-status">
          ${index === 0 && person.submitted ? "TOP SCORE" : "PARTICIPANT"}
        </span>

        <h3>#${index + 1} ${safe(person.name)}</h3>

        <p><strong>Score:</strong> ${person.score}</p>
        <p><strong>Correct:</strong> ${person.correct}</p>
        <p><strong>Wrong:</strong> ${person.wrong}</p>
        <p><strong>Unanswered:</strong> ${person.unanswered}</p>

        <p>
          <strong>Status:</strong>
          ${person.submitted ? "Submitted" : "Not submitted"}
        </p>

        <p><strong>Joined:</strong> ${safe(person.joined_at)}</p>

      </article>
    `).join("");

  }


  // QUESTION ANALYTICS

  if (!questions.length) {

    analyticsBox.innerHTML =
      '<div class="loading-card">No questions added yet.</div>';

    return;
  }

  analyticsBox.innerHTML = questions.map((question, index) => {

    let answered = 0;
    let correct = 0;
    let wrong = 0;

    submissions.forEach(submission => {

      const answer = Array.isArray(submission.answers)
        ? submission.answers.find(
            item => item.question_id === question.id
          )
        : null;

      if (
        !answer ||
        !Number.isInteger(answer.answer_index) ||
        answer.answer_index < 0
      ) {
        return;
      }

      answered++;

      if (answer.answer_index === question.correct_answer) {
        correct++;
      } else {
        wrong++;
      }

    });

    const correctPercent = answered
      ? Math.round(correct / answered * 100)
      : 0;

    return `
      <article class="event-card">

        <span class="event-status">
          QUESTION ${index + 1}
        </span>

        <h3>${safe(question.question_text)}</h3>

        <p><strong>Attempted:</strong> ${answered}</p>
        <p><strong>Correct:</strong> ${correct}</p>
        <p><strong>Wrong:</strong> ${wrong}</p>
        <p><strong>Not answered:</strong> ${submissions.length - answered}</p>
        <p><strong>Correct rate:</strong> ${correctPercent}%</p>
        <p><strong>Points:</strong> ${question.points}</p>

      </article>
    `;

  }).join("");

});


// STARTUP

checkAdmin();

db.auth.onAuthStateChange((event, session) => {
  if (event === "SIGNED_OUT" || !session) {
    setLoggedOut();
  }
});
