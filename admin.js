
const loginSection = document.getElementById("login-section");
const dashboard = document.getElementById("dashboard");
const loginForm = document.getElementById("admin-login");
const logoutButton = document.getElementById("logout-btn");

const eventList = document.getElementById("admin-event-list");
const createEventForm = document.getElementById("create-event-form");
const questionForm = document.getElementById("add-question-form");
const resultsEvent = document.getElementById("results-event");

const IMAGE_BUCKET = "eventx-question-images";
const MAX_IMAGE_SIZE = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];

let adminEvents = [];
let adminTournaments = [];


// =========================================
// COMMON HELPERS
// =========================================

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

function formatDate(value) {
  if (!value) return "Not set";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "Not set";

  return date.toLocaleString();
}

function getValue(id) {
  return document.getElementById(id)?.value?.trim() || "";
}

function getChecked(id) {
  return Boolean(document.getElementById(id)?.checked);
}

function setLoading(id, message) {
  const element = document.getElementById(id);
  if (element) {
    element.innerHTML = `<div class="loading-card">${safe(message)}</div>`;
  }
}

function setLoggedIn(user) {
  loginSection.classList.add("hidden");
  dashboard.classList.remove("hidden");

  document.getElementById("admin-user-email").textContent =
    user.email || "Admin";

  loadAdminEvents();
  loadAdminTournaments();
  loadWheelNames();
  loadOfficialWheelResult();
}

function setLoggedOut() {
  dashboard.classList.add("hidden");
  loginSection.classList.remove("hidden");

  adminEvents = [];
  adminTournaments = [];
}


// =========================================
// ADMIN AUTHENTICATION
// =========================================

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

loginForm.addEventListener("submit", async event => {
  event.preventDefault();

  const email = getValue("admin-email");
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

logoutButton.addEventListener("click", async () => {
  const { error } = await db.auth.signOut();

  if (error) {
    alert(error.message);
    return;
  }

  setLoggedOut();
});


// =========================================
// EVENTS: LOAD AND MANAGE
// =========================================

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
    eventList.innerHTML = adminEvents.map(item => `
      <article class="event-card">
        <span class="event-status">${safe((item.status || "").toUpperCase())}</span>
        <h3>${safe(item.title)}</h3>
        <p>${safe(item.description)}</p>
        <p><strong>Event Code:</strong> ${safe(item.event_code)}</p>
        <p><strong>Prize:</strong> ${safe(item.prize || "Not announced")}</p>
        <p><strong>Start:</strong> ${safe(formatDate(item.start_at))}</p>
        <p><strong>End:</strong> ${safe(formatDate(item.end_at))}</p>

        ${
          item.status === "open"
          ? `<button class="secondary-btn"
              data-event-action="closed"
              data-event-id="${safe(item.id)}">CLOSE EVENT</button>`
          : `<button class="primary-btn"
              data-event-action="open"
              data-event-id="${safe(item.id)}">OPEN EVENT</button>`
        }
      </article>
    `).join("");
  }

  updateEventSelects();
}

function updateEventSelects() {
  const options = adminEvents.map(item => `
    <option value="${safe(item.id)}">${safe(item.title)}</option>
  `).join("");

  document.getElementById("question-event").innerHTML =
    '<option value="">Select an event</option>' + options;

  resultsEvent.innerHTML =
    '<option value="">Select an event</option>' + options;
}

createEventForm.addEventListener("submit", async event => {
  event.preventDefault();

  const title = getValue("event-title");
  const description = getValue("event-description");
  const prize = getValue("event-prize");
  const eventCode = getValue("event-code").toUpperCase();

  const startValue = getValue("event-start");
  const endValue = getValue("event-end");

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

eventList.addEventListener("click", async event => {
  const button = event.target.closest("[data-event-action]");
  if (!button) return;

  const eventId = button.dataset.eventId;
  const newStatus = button.dataset.eventAction;

  if (!confirm(`Are you sure you want to ${newStatus} this event?`)) {
    return;
  }

  button.disabled = true;

  const { error } = await db
    .from("events")
    .update({ status: newStatus })
    .eq("id", eventId);

  if (error) {
    button.disabled = false;
    showMessage("event-action-message", error.message, true);
    return;
  }

  showMessage(
    "event-action-message",
    `Event ${newStatus.toUpperCase()} successfully.`
  );

  await loadAdminEvents();
});


// =========================================
// IMAGE PREVIEW
// =========================================

function setupImagePreview(inputId, previewId) {
  const input = document.getElementById(inputId);
  const preview = document.getElementById(previewId);

  if (!input || !preview) return;

  input.addEventListener("change", () => {
    preview.innerHTML = "";

    const file = input.files?.[0];
    if (!file) return;

    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      input.value = "";
      showMessage(
        "question-message",
        "Only JPG, PNG and WEBP images are allowed.",
        true
      );
      return;
    }

    if (file.size > MAX_IMAGE_SIZE) {
      input.value = "";
      showMessage(
        "question-message",
        "Image size must be 5 MB or less.",
        true
      );
      return;
    }

    const image = document.createElement("img");
    image.src = URL.createObjectURL(file);
    image.alt = "Selected image preview";
    image.style.maxWidth = "180px";
    image.style.maxHeight = "140px";
    image.style.objectFit = "contain";
    image.style.borderRadius = "10px";

    preview.appendChild(image);
  });
}

setupImagePreview("question-image", "question-image-preview");

[0, 1, 2, 3].forEach(index => {
  setupImagePreview(
    `option-image-${index}`,
    `option-image-preview-${index}`
  );
});


// =========================================
// IMAGE UPLOAD
// =========================================

async function uploadQuestionImage(file) {
  if (!file) return null;

  if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
    throw new Error("Only JPG, PNG and WEBP images are allowed.");
  }

  if (file.size > MAX_IMAGE_SIZE) {
    throw new Error("Image size must be 5 MB or less.");
  }

  const extensionMap = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp"
  };

  const extension = extensionMap[file.type];

  if (!extension) {
    throw new Error("Unsupported image type.");
  }

  const filePath = `${crypto.randomUUID()}.${extension}`;

  const { error } = await db.storage
    .from(IMAGE_BUCKET)
    .upload(filePath, file, {
      cacheControl: "3600",
      upsert: false,
      contentType: file.type
    });

  if (error) throw error;

  const { data } = db.storage
    .from(IMAGE_BUCKET)
    .getPublicUrl(filePath);

  return data.publicUrl;
}


// =========================================
// ADD QUESTIONS
// =========================================

questionForm.addEventListener("submit", async event => {
  event.preventDefault();

  const submitButton = questionForm.querySelector('button[type="submit"]');

  const eventId = getValue("question-event");
  const questionText = getValue("question-text");

  const options = [0, 1, 2, 3].map(index =>
    getValue(`option-${index}`)
  );

  const correctAnswer = Number(getValue("correct-answer"));
  const points = Number(getValue("question-points"));
  const timerSeconds = Number(getValue("question-timer"));

  const questionFile =
    document.getElementById("question-image").files?.[0] || null;

  const optionFiles = [0, 1, 2, 3].map(index =>
    document.getElementById(`option-image-${index}`).files?.[0] || null
  );

  if (!eventId) {
    showMessage("question-message", "Select an event first.", true);
    return;
  }

  if (!questionText && !questionFile) {
    showMessage(
      "question-message",
      "Enter question text or upload a question image.",
      true
    );
    return;
  }

  for (let index = 0; index < 4; index++) {
    if (!options[index] && !optionFiles[index]) {
      showMessage(
        "question-message",
        `Option ${String.fromCharCode(65 + index)} needs text or an image.`,
        true
      );
      return;
    }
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
      "Timer must be between 5 and 600 seconds.",
      true
    );
    return;
  }

  const allFiles = [questionFile, ...optionFiles].filter(Boolean);

  for (const file of allFiles) {
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      showMessage(
        "question-message",
        "Only JPG, PNG and WEBP images are allowed.",
        true
      );
      return;
    }

    if (file.size > MAX_IMAGE_SIZE) {
      showMessage(
        "question-message",
        "Each image must be 5 MB or less.",
        true
      );
      return;
    }
  }

  submitButton.disabled = true;
  showMessage("question-message", "Uploading images and adding question...");

  try {
    const questionImageUrl = await uploadQuestionImage(questionFile);
    const optionImageUrls = [];

    for (const file of optionFiles) {
      optionImageUrls.push(await uploadQuestionImage(file));
    }

    const { error } = await db
      .from("questions")
      .insert({
        event_id: eventId,
        question_text: questionText,
        question_image_url: questionImageUrl,
        options,
        option_image_urls: optionImageUrls,
        correct_answer: correctAnswer,
        points,
        timer_seconds: timerSeconds
      });

    if (error) throw error;

    showMessage("question-message", "Question added successfully!");

    questionForm.reset();

    document.getElementById("question-points").value = 1;
    document.getElementById("question-timer").value = 30;

    document.getElementById("question-image-preview").innerHTML = "";

    [0, 1, 2, 3].forEach(index => {
      document.getElementById(`option-image-preview-${index}`).innerHTML = "";
    });

  } catch (error) {
    showMessage(
      "question-message",
      error.message || "Unable to add question.",
      true
    );
  } finally {
    submitButton.disabled = false;
  }
});


// =========================================
// EVENT RESULTS AND ANALYTICS
// =========================================

resultsEvent.addEventListener("change", async () => {
  const eventId = resultsEvent.value;

  const participantBox = document.getElementById("participant-results");
  const summaryBox = document.getElementById("results-summary");
  const analyticsBox = document.getElementById("question-analytics-list");

  if (!eventId) {
    participantBox.innerHTML =
      '<div class="loading-card">Select an event.</div>';

    summaryBox.innerHTML = "";

    analyticsBox.innerHTML =
      '<div class="loading-card">Select an event.</div>';

    return;
  }

  setLoading("participant-results", "Loading results...");
  setLoading("question-analytics-list", "Loading analytics...");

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
      .select("id,question_text,question_image_url,options,option_image_urls,correct_answer,points")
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
        <p><strong>Score:</strong> ${safe(person.score)}</p>
        <p><strong>Correct:</strong> ${person.correct}</p>
        <p><strong>Wrong:</strong> ${person.wrong}</p>
        <p><strong>Unanswered:</strong> ${person.unanswered}</p>
        <p><strong>Status:</strong> ${person.submitted ? "Submitted" : "Not submitted"}</p>
        <p><strong>Joined:</strong> ${safe(formatDate(person.joined_at))}</p>
      </article>
    `).join("");
  }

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
        ? submission.answers.find(item => item.question_id === question.id)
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
        <span class="event-status">QUESTION ${index + 1}</span>

        <h3>${safe(question.question_text || "Image question")}</h3>

        ${question.question_image_url
          ? `<img src="${safe(question.question_image_url)}"
                  alt="Question"
                  style="max-width:100%;max-height:180px;object-fit:contain;">`
          : ""}

        <p><strong>Attempted:</strong> ${answered}</p>
        <p><strong>Correct:</strong> ${correct}</p>
        <p><strong>Wrong:</strong> ${wrong}</p>
        <p><strong>Not answered:</strong> ${submissions.length - answered}</p>
        <p><strong>Correct rate:</strong> ${correctPercent}%</p>
        <p><strong>Points:</strong> ${safe(question.points)}</p>
      </article>
    `;
  }).join("");
});


// =========================================
// TOURNAMENT: LOAD
// =========================================

async function loadAdminTournaments() {
  setLoading("admin-tournament-list", "Loading tournaments...");

  const { data, error } = await db
    .from("tournaments")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    setLoading("admin-tournament-list", error.message);
    showMessage("tournament-action-message", error.message, true);
    return;
  }

  adminTournaments = data || [];

  updateTournamentSelects();
  renderAdminTournaments();
}

function updateTournamentSelects() {
  const options = adminTournaments.map(item => `
    <option value="${safe(item.id)}">${safe(item.title)}</option>
  `).join("");

  const selectIds = [
    "registration-tournament",
    "result-tournament",
    "leaderboard-tournament"
  ];

  selectIds.forEach(id => {
    const select = document.getElementById(id);
    if (!select) return;

    const oldValue = select.value;

    select.innerHTML =
      '<option value="">Select tournament</option>' + options;

    if (adminTournaments.some(item => item.id === oldValue)) {
      select.value = oldValue;
    }
  });
}


// =========================================
// TOURNAMENT: DISPLAY ADMIN CARDS
// =========================================

function renderAdminTournaments() {
  const list = document.getElementById("admin-tournament-list");

  if (!adminTournaments.length) {
    list.innerHTML =
      '<div class="loading-card">No tournaments created yet.</div>';
    return;
  }

  list.innerHTML = adminTournaments.map(item => `
    <article class="event-card">
      <span class="event-status">
        ${safe((item.status || "").toUpperCase())}
      </span>

      <h3>${safe(item.title)}</h3>

      <p><strong>Game:</strong> ${safe(item.game_name)}</p>
      <p>${safe(item.description || "")}</p>

      <p><strong>Start:</strong> ${safe(formatDate(item.start_at))}</p>
      <p><strong>End:</strong> ${safe(formatDate(item.end_at))}</p>

      <p><strong>Registration:</strong>
        ${item.registration_open ? "Open" : "Closed"}
      </p>

      <p><strong>Website:</strong>
        ${item.is_published ? "Published" : "Hidden"}
      </p>

      <p><strong>First Prize:</strong> ${safe(item.first_prize || "Not set")}</p>
      <p><strong>Second Prize:</strong> ${safe(item.second_prize || "Not set")}</p>
      <p><strong>Third Prize:</strong> ${safe(item.third_prize || "Not set")}</p>

      <button
        type="button"
        class="secondary-btn"
        data-tournament-registration="${safe(item.id)}">
        VIEW REGISTRATIONS
      </button>

      <button
        type="button"
        class="secondary-btn"
        data-tournament-toggle-registration="${safe(item.id)}">
        ${item.registration_open ? "CLOSE REGISTRATION" : "OPEN REGISTRATION"}
      </button>

      <button
        type="button"
        class="secondary-btn"
        data-tournament-toggle-publish="${safe(item.id)}">
        ${item.is_published ? "UNPUBLISH" : "PUBLISH"}
      </button>

      <button
        type="button"
        class="primary-btn"
        data-tournament-status="${safe(item.id)}">
        CHANGE STATUS
      </button>
    </article>
  `).join("");
}


// =========================================
// TOURNAMENT: CREATE
// =========================================

const createTournamentForm =
  document.getElementById("create-tournament-form");

createTournamentForm.addEventListener("submit", async event => {
  event.preventDefault();

  const title = getValue("tournament-title");
  const gameName = getValue("tournament-game");

  const description = getValue("tournament-description");
  const rules = getValue("tournament-rules");

  const startValue = getValue("tournament-start");
  const endValue = getValue("tournament-end");

  const status = getValue("tournament-status");

  const firstPrize = getValue("first-prize");
  const secondPrize = getValue("second-prize");
  const thirdPrize = getValue("third-prize");

  const registrationOpen =
    getChecked("tournament-registration-open");

  const published =
    getChecked("tournament-published");

  if (!title || !gameName) {
    showMessage(
      "tournament-create-message",
      "Tournament name and game are required.",
      true
    );
    return;
  }

  let startAt = null;
  let endAt = null;

  if (startValue) {
    startAt = new Date(startValue);

    if (Number.isNaN(startAt.getTime())) {
      showMessage(
        "tournament-create-message",
        "Invalid tournament start date.",
        true
      );
      return;
    }
  }

  if (endValue) {
    endAt = new Date(endValue);

    if (Number.isNaN(endAt.getTime())) {
      showMessage(
        "tournament-create-message",
        "Invalid tournament end date.",
        true
      );
      return;
    }
  }

  if (startAt && endAt && endAt <= startAt) {
    showMessage(
      "tournament-create-message",
      "End date must be after start date.",
      true
    );
    return;
  }

  showMessage(
    "tournament-create-message",
    "Creating tournament..."
  );

  const button = createTournamentForm.querySelector(
    'button[type="submit"]'
  );

  button.disabled = true;

  const { error } = await db
    .from("tournaments")
    .insert({
      title,
      game_name: gameName,
      description,
      rules,
      status,
      start_at: startAt ? startAt.toISOString() : null,
      end_at: endAt ? endAt.toISOString() : null,
      registration_open: registrationOpen,
      is_published: published,
      first_prize: firstPrize,
      second_prize: secondPrize,
      third_prize: thirdPrize
    });

  button.disabled = false;

  if (error) {
    showMessage(
      "tournament-create-message",
      error.message,
      true
    );
    return;
  }

  showMessage(
    "tournament-create-message",
    "Tournament created successfully!"
  );

  createTournamentForm.reset();

  document.getElementById("tournament-registration-open").checked = true;
  document.getElementById("tournament-published").checked = true;

  await loadAdminTournaments();
});


// =========================================
// TOURNAMENT: ADMIN ACTIONS
// =========================================

document.getElementById("admin-tournament-list")
  .addEventListener("click", async event => {

    const registrationButton =
      event.target.closest("[data-tournament-registration]");

    const registrationToggle =
      event.target.closest("[data-tournament-toggle-registration]");

    const publishToggle =
      event.target.closest("[data-tournament-toggle-publish]");

    const statusButton =
      event.target.closest("[data-tournament-status]");

    if (registrationButton) {
      const id = registrationButton.dataset.tournamentRegistration;

      const select = document.getElementById("registration-tournament");
      select.value = id;

      await loadTournamentRegistrations(id);

      document.getElementById("registration-tournament")
        .scrollIntoView({ behavior: "smooth", block: "center" });

      return;
    }

    if (registrationToggle) {
      const id = registrationToggle.dataset.tournamentToggleRegistration;
      const tournament = adminTournaments.find(item => item.id === id);

      if (!tournament) return;

      const newValue = !tournament.registration_open;

      if (!confirm(
        `${newValue ? "Open" : "Close"} registration for ${tournament.title}?`
      )) return;

      registrationToggle.disabled = true;

      const { error } = await db
        .from("tournaments")
        .update({ registration_open: newValue })
        .eq("id", id);

      if (error) {
        showMessage("tournament-action-message", error.message, true);
      } else {
        showMessage(
          "tournament-action-message",
          `Registration ${newValue ? "opened" : "closed"}.`
        );
      }

      await loadAdminTournaments();
      return;
    }

    if (publishToggle) {
      const id = publishToggle.dataset.tournamentTogglePublish;
      const tournament = adminTournaments.find(item => item.id === id);

      if (!tournament) return;

      const newValue = !tournament.is_published;

      if (!confirm(
        `${newValue ? "Publish" : "Unpublish"} ${tournament.title}?`
      )) return;

      publishToggle.disabled = true;

      const { error } = await db
        .from("tournaments")
        .update({ is_published: newValue })
        .eq("id", id);

      if (error) {
        showMessage("tournament-action-message", error.message, true);
      } else {
        showMessage(
          "tournament-action-message",
          `Tournament ${newValue ? "published" : "unpublished"}.`
        );
      }

      await loadAdminTournaments();
      return;
    }

    if (statusButton) {
      const id = statusButton.dataset.tournamentStatus;
      const tournament = adminTournaments.find(item => item.id === id);

      if (!tournament) return;

      const options = ["upcoming", "live", "completed"];

      const currentIndex = options.indexOf(tournament.status);
      const nextStatus = options[(currentIndex + 1) % options.length];

      if (!confirm(
        `Change ${tournament.title} status to ${nextStatus.toUpperCase()}?`
      )) return;

      statusButton.disabled = true;

      const { error } = await db
        .from("tournaments")
        .update({ status: nextStatus })
        .eq("id", id);

      if (error) {
        showMessage("tournament-action-message", error.message, true);
      } else {
        showMessage(
          "tournament-action-message",
          `Tournament status changed to ${nextStatus}.`
        );
      }

      await loadAdminTournaments();
    }
  });


// =========================================
// TOURNAMENT: LOAD REGISTRATIONS
// =========================================

async function loadTournamentRegistrations(tournamentId) {
  const list = document.getElementById("tournament-registration-list");

  if (!tournamentId) {
    list.innerHTML =
      '<div class="loading-card">Select a tournament.</div>';
    return;
  }

  list.innerHTML =
    '<div class="loading-card">Loading registrations...</div>';

  const { data, error } = await db
    .from("tournament_registrations")
    .select("id,player_name,game_player_id,created_at")
    .eq("tournament_id", tournamentId)
    .order("created_at", { ascending: true });

  if (error) {
    list.innerHTML =
      `<div class="loading-card">${safe(error.message)}</div>`;
    return;
  }

  if (!data || !data.length) {
    list.innerHTML =
      '<div class="loading-card">No players registered yet.</div>';
    return;
  }

  list.innerHTML = data.map(player => `
    <article class="event-card">
      <span class="event-status">REGISTERED PLAYER</span>

      <h3>${safe(player.player_name)}</h3>

      <p>
        <strong>Game ID:</strong>
        ${safe(player.game_player_id)}
      </p>

      <p>
        <strong>Registration:</strong>
        ${safe(formatDate(player.created_at))}
      </p>

      <button
        type="button"
        class="secondary-btn"
        data-use-player="${safe(player.id)}"
        data-player-name="${safe(player.player_name)}"
        data-player-game-id="${safe(player.game_player_id)}">
        ENTER RESULT
      </button>
    </article>
  `).join("");
}

document.getElementById("registration-tournament")
  .addEventListener("change", async event => {
    await loadTournamentRegistrations(event.target.value);
  });

document.getElementById("tournament-registration-list")
  .addEventListener("click", event => {
    const button = event.target.closest("[data-use-player]");
    if (!button) return;

    const tournamentId =
      document.getElementById("registration-tournament").value;

    document.getElementById("result-tournament").value = tournamentId;

    document.getElementById("result-player-name").value =
      button.dataset.playerName;

    document.getElementById("result-game-player-id").value =
      button.dataset.playerGameId;

    document.getElementById("result-points").value = 0;
    document.getElementById("result-rank").value = "";
    document.getElementById("result-remarks").value = "";
    document.getElementById("result-published").checked = false;

    document.getElementById("tournament-result-form")
      .scrollIntoView({ behavior: "smooth", block: "center" });
  });


// =========================================
// TOURNAMENT: SAVE / UPDATE PLAYER RESULT
// =========================================

document.getElementById("tournament-result-form")
  .addEventListener("submit", async event => {

    event.preventDefault();

    const tournamentId = getValue("result-tournament");
    const playerName = getValue("result-player-name");
    const gamePlayerId = getValue("result-game-player-id");

    const points = Number(getValue("result-points"));
    const rankValue = getValue("result-rank");

    const rank = rankValue ? Number(rankValue) : null;

    const remarks = getValue("result-remarks");
    const published = getChecked("result-published");

    if (!tournamentId || !playerName || !gamePlayerId) {
      showMessage(
        "tournament-result-message",
        "Tournament, player name and Game ID are required.",
        true
      );
      return;
    }

    if (!Number.isFinite(points) || points < 0) {
      showMessage(
        "tournament-result-message",
        "Enter valid points.",
        true
      );
      return;
    }

    if (
      rank !== null &&
      (!Number.isInteger(rank) || rank < 1)
    ) {
      showMessage(
        "tournament-result-message",
        "Rank must be a positive whole number.",
        true
      );
      return;
    }

    const button = event.currentTarget.querySelector(
      'button[type="submit"]'
    );

    button.disabled = true;

    showMessage(
      "tournament-result-message",
      "Saving player result..."
    );

    const resultData = {
      tournament_id: tournamentId,
      player_name: playerName,
      game_player_id: gamePlayerId,
      points,
      rank,
      remarks,
      is_published: published
    };

    const { error } = await db
      .from("tournament_results")
      .upsert(resultData, {
        onConflict: "tournament_id,game_player_id"
      });

    button.disabled = false;

    if (error) {
      showMessage(
        "tournament-result-message",
        error.message,
        true
      );
      return;
    }

    showMessage(
      "tournament-result-message",
      "Player result saved successfully!"
    );

    await loadTournamentLeaderboard(tournamentId);
  });


// =========================================
// TOURNAMENT: LEADERBOARD
// =========================================

async function loadTournamentLeaderboard(tournamentId) {
  const list = document.getElementById("admin-tournament-leaderboard");

  if (!tournamentId) {
    list.innerHTML =
      '<div class="loading-card">Select a tournament.</div>';
    return;
  }

  list.innerHTML =
    '<div class="loading-card">Loading leaderboard...</div>';

  const { data, error } = await db
    .from("tournament_results")
    .select("id,player_name,game_player_id,points,rank,remarks,is_published")
    .eq("tournament_id", tournamentId)
    .order("points", { ascending: false });

  if (error) {
    list.innerHTML =
      `<div class="loading-card">${safe(error.message)}</div>`;
    return;
  }

  if (!data || !data.length) {
    list.innerHTML =
      '<div class="loading-card">No player results entered yet.</div>';
    return;
  }

  list.innerHTML = data.map(player => `
    <article class="event-card">
      <span class="event-status">
        ${player.is_published ? "PUBLISHED" : "DRAFT"}
      </span>

      <h3>${safe(player.player_name)}</h3>

      <p><strong>Game ID:</strong> ${safe(player.game_player_id)}</p>
      <p><strong>Points:</strong> ${safe(player.points)}</p>
      <p><strong>Rank:</strong> ${safe(player.rank ?? "Not assigned")}</p>
      <p><strong>Remarks:</strong> ${safe(player.remarks || "None")}</p>

      <button
        type="button"
        class="secondary-btn"
        data-result-toggle="${safe(player.id)}"
        data-result-published="${player.is_published}">
        ${player.is_published ? "UNPUBLISH RESULT" : "PUBLISH RESULT"}
      </button>
    </article>
  `).join("");
}

document.getElementById("leaderboard-tournament")
  .addEventListener("change", async event => {
    await loadTournamentLeaderboard(event.target.value);
  });

document.getElementById("admin-tournament-leaderboard")
  .addEventListener("click", async event => {

    const button = event.target.closest("[data-result-toggle]");
    if (!button) return;

    const id = button.dataset.resultToggle;
    const currentlyPublished =
      button.dataset.resultPublished === "true";

    const newValue = !currentlyPublished;

    if (!confirm(
      `${newValue ? "Publish" : "Unpublish"} this player's result?`
    )) return;

    button.disabled = true;

    const { error } = await db
      .from("tournament_results")
      .update({ is_published: newValue })
      .eq("id", id);

    if (error) {
      showMessage("leaderboard-message", error.message, true);
      button.disabled = false;
      return;
    }

    showMessage(
      "leaderboard-message",
      `Result ${newValue ? "published" : "unpublished"}.`
    );

    const tournamentId =
      document.getElementById("leaderboard-tournament").value;

    await loadTournamentLeaderboard(tournamentId);
  });


// =========================================
// LUCKY WHEEL: LOAD NAMES
// =========================================

async function loadWheelNames() {
  const list = document.getElementById("wheel-name-list");
  if (!list) return;

  list.innerHTML =
    '<div class="loading-card">Loading names...</div>';

  const { data, error } = await db
    .from("wheel_names")
    .select("id,name,created_at")
    .order("created_at", { ascending: true });

  if (error) {
    list.innerHTML =
      `<div class="loading-card">${safe(error.message)}</div>`;
    return;
  }

  if (!data || data.length === 0) {
    list.innerHTML =
      '<div class="loading-card">No names added yet.</div>';
    return;
  }

  list.innerHTML = data.map(item => `
    <article class="event-card">
      <h3>${safe(item.name)}</h3>

      <button
        type="button"
        class="secondary-btn"
        data-delete-wheel-name="${safe(item.id)}">
        Delete
      </button>
    </article>
  `).join("");
}


// =========================================
// LUCKY WHEEL: ADD NAME
// =========================================

const wheelNameForm = document.getElementById("wheel-name-form");

wheelNameForm.addEventListener("submit", async event => {
  event.preventDefault();

  const input = document.getElementById("wheel-name-input");
  const name = input.value.trim();

  if (!name || name.length > 60) {
    showMessage(
      "wheel-message",
      "Enter a name between 1 and 60 characters.",
      true
    );
    return;
  }

  showMessage("wheel-message", "Adding name...");

  const { error } = await db
    .from("wheel_names")
    .insert({ name });

  if (error) {
    showMessage("wheel-message", error.message, true);
    return;
  }

  input.value = "";

  showMessage("wheel-message", "Name added successfully!");

  await loadWheelNames();
});


// =========================================
// LUCKY WHEEL: DELETE NAME
// =========================================

document.getElementById("wheel-name-list")
  .addEventListener("click", async event => {

    const button = event.target.closest("[data-delete-wheel-name]");
    if (!button) return;

    const id = button.dataset.deleteWheelName;

    if (!confirm("Delete this name from the wheel?")) return;

    button.disabled = true;

    const { error } = await db
      .from("wheel_names")
      .delete()
      .eq("id", id);

    if (error) {
      showMessage("wheel-message", error.message, true);
      button.disabled = false;
      return;
    }

    showMessage("wheel-message", "Name deleted.");

    await loadWheelNames();
  });


// =========================================
// LUCKY WHEEL: OFFICIAL RESULT
// =========================================

async function loadOfficialWheelResult() {
  const resultElement =
    document.getElementById("official-wheel-admin-result");

  if (!resultElement) return;

  const { data, error } = await db
    .from("wheel_official_result")
    .select("selected_name,updated_at")
    .eq("id", true)
    .maybeSingle();

  if (error) {
    resultElement.textContent =
      "Unable to load official result.";
    return;
  }

  resultElement.textContent = data?.selected_name
    ? `Official Result: ${data.selected_name}`
    : "No official result yet.";
}


// =========================================
// LUCKY WHEEL: OFFICIAL SPIN
// =========================================

const officialSpinButton =
  document.getElementById("official-spin-btn");

officialSpinButton.addEventListener("click", async () => {
  if (!confirm(
    "Start the official Lucky Wheel spin? The saved result will update."
  )) {
    return;
  }

  officialSpinButton.disabled = true;
  officialSpinButton.textContent = "Spinning...";

  showMessage("wheel-message", "Official spin running...");

  try {
    const { data, error } = await db.rpc("spin_official_wheel");

    if (error) throw error;

    document.getElementById("official-wheel-admin-result").textContent =
      `Official Result: ${data}`;

    showMessage(
      "wheel-message",
      "Official result saved successfully!"
    );

  } catch (error) {
    showMessage(
      "wheel-message",
      error.message || "Official spin failed.",
      true
    );
  } finally {
    officialSpinButton.disabled = false;
    officialSpinButton.textContent = "Spin Official Wheel";
  }
});


// =========================================
// STARTUP
// =========================================

checkAdmin();

db.auth.onAuthStateChange((event, session) => {
  if (event === "SIGNED_OUT" || !session) {
    setLoggedOut();
  }
});
