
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
  loadWheelNames();
  loadOfficialWheelResult();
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


// =========================================
// ADMIN LOGIN
// =========================================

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


// =========================================
// ADMIN LOGOUT
// =========================================

logoutButton.addEventListener("click", async () => {
  const { error } = await db.auth.signOut();

  if (error) {
    alert(error.message);
    return;
  }

  setLoggedOut();
});


// =========================================
// LOAD EVENTS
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
    eventList.innerHTML = adminEvents.map(event => `
      <article class="event-card">
        <span class="event-status">${safe((event.status || "").toUpperCase())}</span>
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
              data-event-id="${safe(event.id)}">CLOSE EVENT</button>`
          : `<button class="primary-btn"
              data-event-action="open"
              data-event-id="${safe(event.id)}">OPEN EVENT</button>`
        }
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


// =========================================
// CREATE EVENT
// =========================================

createEventForm.addEventListener("submit", async event => {
  event.preventDefault();

  const title = document.getElementById("event-title").value.trim();
  const description = document.getElementById("event-description").value.trim();
  const prize = document.getElementById("event-prize").value.trim();
  const eventCode = document.getElementById("event-code").value.trim().toUpperCase();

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
    showMessage("create-event-message", "Please select valid start and end times.", true);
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


// =========================================
// OPEN / CLOSE EVENTS
// =========================================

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
      showMessage("question-message", "Only JPG, PNG and WEBP images are allowed.", true);
      return;
    }

    if (file.size > MAX_IMAGE_SIZE) {
      input.value = "";
      showMessage("question-message", "Image size must be 5 MB or less.", true);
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
// UPLOAD IMAGE TO SUPABASE STORAGE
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

  const filePath =
    `${crypto.randomUUID()}.${extension}`;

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
// ADD QUESTIONS WITH IMAGES
// =========================================

questionForm.addEventListener("submit", async event => {
  event.preventDefault();

  const submitButton = questionForm.querySelector('button[type="submit"]');

  const eventId = document.getElementById("question-event").value;
  const questionText = document.getElementById("question-text").value.trim();

  const options = [0, 1, 2, 3].map(index =>
    document.getElementById(`option-${index}`).value.trim()
  );

  const correctAnswer = Number(
    document.getElementById("correct-answer").value
  );

  const points = Number(
    document.getElementById("question-points").value
  );

  const timerSeconds = Number(
    document.getElementById("question-timer").value
  );

  const questionFile = document.getElementById("question-image").files?.[0] || null;

  const optionFiles = [0, 1, 2, 3].map(index =>
    document.getElementById(`option-image-${index}`).files?.[0] || null
  );

  if (!eventId) {
    showMessage("question-message", "Select an event first.", true);
    return;
  }

  if (!questionText && !questionFile) {
    showMessage("question-message", "Enter question text or upload a question image.", true);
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

  if (!Number.isInteger(timerSeconds) || timerSeconds < 5 || timerSeconds > 600) {
    showMessage("question-message", "Timer must be between 5 and 600 seconds.", true);
    return;
  }

  const allFiles = [questionFile, ...optionFiles].filter(Boolean);

  for (const file of allFiles) {
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      showMessage("question-message", "Only JPG, PNG and WEBP images are allowed.", true);
      return;
    }

    if (file.size > MAX_IMAGE_SIZE) {
      showMessage("question-message", "Each image must be 5 MB or less.", true);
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
    showMessage("question-message", error.message || "Unable to add question.", true);
  } finally {
    submitButton.disabled = false;
  }
});


// =========================================
// RESULTS AND QUESTION ANALYTICS
// =========================================

resultsEvent.addEventListener("change", async () => {
  const eventId = resultsEvent.value;

  const participantBox = document.getElementById("participant-results");
  const summaryBox = document.getElementById("results-summary");
  const analyticsBox = document.getElementById("question-analytics-list");

  if (!eventId) {
    participantBox.innerHTML = '<div class="loading-card">Select an event.</div>';
    summaryBox.innerHTML = "";
    analyticsBox.innerHTML = '<div class="loading-card">Select an event.</div>';
    return;
  }

  participantBox.innerHTML = '<div class="loading-card">Loading results...</div>';
  analyticsBox.innerHTML = '<div class="loading-card">Loading analytics...</div>';

  const [participantsResult, submissionsResult, questionsResult] =
    await Promise.all([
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
    const answers = Array.isArray(submission?.answers) ? submission.answers : [];

    let correct = 0;
    let wrong = 0;
    let unanswered = 0;

    questions.forEach(question => {
      const answer = answers.find(item => item.question_id === question.id);

      if (!answer || !Number.isInteger(answer.answer_index) || answer.answer_index < 0) {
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
    participantBox.innerHTML = '<div class="loading-card">No participants yet.</div>';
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
        <p><strong>Joined:</strong> ${safe(person.joined_at)}</p>
      </article>
    `).join("");
  }

  if (!questions.length) {
    analyticsBox.innerHTML = '<div class="loading-card">No questions added yet.</div>';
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

      if (!answer || !Number.isInteger(answer.answer_index) || answer.answer_index < 0) {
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
        <p><strong>Points:</strong> ${question.points}</p>
      </article>
    `;
  }).join("");
});


// =========================================
// LUCKY WHEEL: LOAD NAMES
// =========================================

async function loadWheelNames() {
  const list = document.getElementById("wheel-name-list");
  if (!list) return;

  list.innerHTML = '<div class="loading-card">Loading names...</div>';

  const { data, error } = await db
    .from("wheel_names")
    .select("id,name,created_at")
    .order("created_at", { ascending: true });

  if (error) {
    list.innerHTML = `<div class="loading-card">${safe(error.message)}</div>`;
    return;
  }

  if (!data || data.length === 0) {
    list.innerHTML = '<div class="loading-card">No names added yet.</div>';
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
    showMessage("wheel-message", "Enter a name between 1 and 60 characters.", true);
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

document.getElementById("wheel-name-list").addEventListener("click", async event => {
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
  const resultElement = document.getElementById("official-wheel-admin-result");
  if (!resultElement) return;

  const { data, error } = await db
    .from("wheel_official_result")
    .select("selected_name,updated_at")
    .eq("id", true)
    .maybeSingle();

  if (error) {
    resultElement.textContent = "Unable to load official result.";
    return;
  }

  resultElement.textContent = data?.selected_name
    ? `Official Result: ${data.selected_name}`
    : "No official result yet.";
}


// =========================================
// LUCKY WHEEL: OFFICIAL SPIN
// =========================================

const officialSpinButton = document.getElementById("official-spin-btn");

officialSpinButton.addEventListener("click", async () => {
  if (!confirm("Start the official Lucky Wheel spin? The saved result will update for all visitors.")) {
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

    showMessage("wheel-message", "Official result saved successfully!");

  } catch (error) {
    showMessage("wheel-message", error.message || "Official spin failed.", true);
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
