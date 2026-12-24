const fileInput = document.getElementById("fileInput");
const dropzone = document.getElementById("dropzone");
const uploadPrompt = document.getElementById("uploadPrompt");
const previewWrap = document.getElementById("imagePreviewWrap");
const imagePreview = document.getElementById("imagePreview");
const overlay = document.getElementById("overlay");
const analyzeButton = document.getElementById("analyzeButton");
const emptyState = document.getElementById("emptyState");
const results = document.getElementById("results");
const analysisTime = document.getElementById("analysisTime");
const resetButton = document.getElementById("resetButton");
const uploadError = document.getElementById("uploadError");
const historyList = document.getElementById("historyList");
const historyEmpty = document.getElementById("historyEmpty");
const historyCount = document.getElementById("historyCount");
const historyError = document.getElementById("historyError");
let selectedFile = null;
let selectedRecordId = null;
let lastMarkers = [];
let historyObjectUrls = [];

const database = new Promise((resolve, reject) => {
  if (!window.indexedDB) {
    reject(new Error("This browser does not support local image storage."));
    return;
  }
  const request = indexedDB.open("parasight-local-images", 1);
  request.onupgradeneeded = () => {
    const store = request.result.createObjectStore("images", { keyPath: "id" });
    store.createIndex("createdAt", "createdAt");
  };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error || new Error("Database could not be opened."));
  request.onblocked = () => reject(new Error("Database upgrade is blocked by another open tab."));
});

function storeRecord(record) {
  return database.then(db => new Promise((resolve, reject) => {
    const transaction = db.transaction("images", "readwrite");
    transaction.objectStore("images").put(record);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error("Image could not be saved."));
    transaction.onabort = () => reject(transaction.error || new Error("Image save was cancelled."));
  }));
}

function readRecords() {
  return database.then(db => new Promise((resolve, reject) => {
    const request = db.transaction("images").objectStore("images").getAll();
    request.onsuccess = () => resolve(request.result.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    request.onerror = () => reject(request.error || new Error("Saved images could not be loaded."));
  }));
}

function readRecord(id) {
  return database.then(db => new Promise((resolve, reject) => {
    const request = db.transaction("images").objectStore("images").get(id);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Saved image could not be opened."));
  }));
}

function removeRecord(id) {
  return database.then(db => new Promise((resolve, reject) => {
    const transaction = db.transaction("images", "readwrite");
    transaction.objectStore("images").delete(id);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error("Saved image could not be deleted."));
    transaction.onabort = () => reject(transaction.error || new Error("Image deletion was cancelled."));
  }));
}

loadHistory();

["dragenter", "dragover"].forEach(name => {
  dropzone.addEventListener(name, event => {
    event.preventDefault();
    dropzone.classList.add("dragging");
  });
});

["dragleave", "drop"].forEach(name => {
  dropzone.addEventListener(name, event => {
    event.preventDefault();
    dropzone.classList.remove("dragging");
  });
});

dropzone.addEventListener("drop", event => {
  const file = event.dataTransfer.files[0];
  if (file) loadFile(file);
});

fileInput.addEventListener("change", event => {
  if (event.target.files[0]) loadFile(event.target.files[0]);
});

function loadFile(file) {
  uploadError.hidden = true;
  if (!file.type.startsWith("image/")) {
    showUploadError("Please choose a PNG, JPG or WEBP image.");
    return;
  }
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
    showUploadError("This file format is not supported.");
    return;
  }
  if (file.size > 20 * 1024 * 1024) {
    showUploadError("Please choose an image smaller than 20 MB.");
    return;
  }
  displayImage(file, crypto.randomUUID(), true);
}

function displayImage(file, recordId, shouldSave, savedRecord = null) {
  selectedFile = file;
  selectedRecordId = recordId;
  uploadError.hidden = true;
  analyzeButton.disabled = true;
  const reader = new FileReader();
  reader.onerror = () => {
    if (selectedRecordId === recordId) showUploadError("The image could not be read.");
  };
  imagePreview.onerror = () => {
    if (selectedRecordId === recordId) showUploadError("The image could not be displayed.");
  };
  reader.onload = event => {
    if (selectedRecordId !== recordId) return;
    imagePreview.onload = async () => {
      if (selectedRecordId !== recordId) return;
      uploadPrompt.hidden = true;
      previewWrap.hidden = false;
      resetButton.hidden = false;
      overlay.width = imagePreview.clientWidth;
      overlay.height = imagePreview.clientHeight;
      lastMarkers = [];
      fileInput.value = "";
      if (savedRecord?.analysis) {
        await drawMarkers(savedRecord.analysis.markers);
        showResults(savedRecord.analysis, savedRecord.elapsed || 0);
      } else {
        emptyState.hidden = false;
        results.hidden = true;
        analysisTime.textContent = "Waiting for image";
      }
      analyzeButton.querySelector("span").textContent = savedRecord?.analysis
        ? "Analyze image again"
        : "Analyze image";
      if (shouldSave) {
        const record = {
          id: recordId,
          name: file.name,
          type: file.type,
          size: file.size,
          image: file,
          createdAt: new Date().toISOString(),
          analysis: null,
          elapsed: null
        };
        try {
          await storeRecord(record);
          await loadHistory();
        } catch (error) {
          if (selectedRecordId === recordId) {
            showUploadError(`Image loaded, but could not be saved: ${error.message}`);
          }
        }
      }
      if (selectedRecordId === recordId) analyzeButton.disabled = false;
    };
    imagePreview.src = event.target.result;
  };
  reader.readAsDataURL(file);
}

function showUploadError(message) {
  uploadError.textContent = message;
  uploadError.hidden = false;
}

async function loadHistory() {
  historyError.hidden = true;
  try {
    const records = await readRecords();
    historyObjectUrls.forEach(url => URL.revokeObjectURL(url));
    historyObjectUrls = [];
    historyList.replaceChildren();
    historyCount.textContent = `${records.length} ${records.length === 1 ? "image" : "images"}`;
    historyEmpty.hidden = records.length > 0;

    for (const record of records) {
      const item = document.createElement("article");
      item.className = "history-item";

      const openButton = document.createElement("button");
      openButton.type = "button";
      openButton.className = "history-open";
      openButton.dataset.action = "open";
      openButton.dataset.id = record.id;
      openButton.setAttribute("aria-label", `Open ${record.name}`);

      const thumbnail = document.createElement("img");
      thumbnail.alt = "";
      const imageUrl = URL.createObjectURL(record.image);
      historyObjectUrls.push(imageUrl);
      thumbnail.src = imageUrl;
      openButton.append(thumbnail);

      const details = document.createElement("span");
      details.className = "history-details";
      const name = document.createElement("strong");
      name.textContent = record.name;
      const metadata = document.createElement("small");
      const savedDate = new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short"
      }).format(new Date(record.createdAt));
      metadata.textContent = `${savedDate} · ${record.analysis ? "Analyzed" : "Not analyzed"}`;
      details.append(name, metadata);
      openButton.append(details);

      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.className = "history-delete";
      deleteButton.dataset.action = "delete";
      deleteButton.dataset.id = record.id;
      deleteButton.textContent = "Delete";
      deleteButton.setAttribute("aria-label", `Delete ${record.name} from saved images`);

      item.append(openButton, deleteButton);
      historyList.append(item);
    }
  } catch (error) {
    historyError.textContent = `Saved images could not be loaded: ${error.message}`;
    historyError.hidden = false;
  }
}

historyList.addEventListener("click", async event => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const { action, id } = button.dataset;
  historyError.hidden = true;

  try {
    if (action === "delete") {
      await removeRecord(id);
      if (selectedRecordId === id) selectedRecordId = null;
      await loadHistory();
      return;
    }

    const record = await readRecord(id);
    if (!record) throw new Error("This saved image no longer exists.");
    const file = new File([record.image], record.name, { type: record.type });
    uploadError.hidden = true;
    displayImage(file, record.id, false, record);
  } catch (error) {
    historyError.textContent = `Saved image could not be ${action === "delete" ? "deleted" : "opened"}: ${error.message}`;
    historyError.hidden = false;
  }
});

resetButton.addEventListener("click", resetWorkspace);

function resetWorkspace() {
  selectedFile = null;
  selectedRecordId = null;
  lastMarkers = [];
  fileInput.value = "";
  imagePreview.removeAttribute("src");
  uploadPrompt.hidden = false;
  previewWrap.hidden = true;
  analyzeButton.disabled = true;
  analyzeButton.querySelector("span").textContent = "Analyze image";
  resetButton.hidden = true;
  uploadError.hidden = true;
  emptyState.hidden = false;
  results.hidden = true;
  analysisTime.textContent = "Waiting for image";
  const ctx = overlay.getContext("2d");
  ctx.clearRect(0, 0, overlay.width, overlay.height);
}

analyzeButton.addEventListener("click", async () => {
  if (!selectedFile) return;
  uploadError.hidden = true;
  analyzeButton.disabled = true;
  analyzeButton.querySelector("span").textContent = "Analyzing...";
  analyzeButton.setAttribute("aria-busy", "true");
  const started = performance.now();

  try {
    await new Promise(resolve => setTimeout(resolve, 750));
    const analysis = analyzeImage(imagePreview);
    const elapsed = performance.now() - started;
    await drawMarkers(analysis.markers);
    showResults(analysis, elapsed);
    if (selectedRecordId) {
      try {
        const record = await readRecord(selectedRecordId);
        if (!record) throw new Error("The image is no longer in saved history.");
        record.analysis = analysis;
        record.elapsed = elapsed;
        record.analyzedAt = new Date().toISOString();
        await storeRecord(record);
        await loadHistory();
      } catch (error) {
        showUploadError(`Results are shown, but could not be saved: ${error.message}`);
      }
    }
  } catch (error) {
    showUploadError(`Image analysis could not be completed: ${error.message}`);
  } finally {
    analyzeButton.disabled = false;
    analyzeButton.querySelector("span").textContent = "Analyze image again";
    analyzeButton.removeAttribute("aria-busy");
  }
});

function analyzeImage(img) {
  const canvas = document.createElement("canvas");
  const maxSide = 700;
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;

  let sum = 0, sumSq = 0, darkPixels = 0, purplePixels = 0;
  const candidates = [];
  const step = 8;

  for (let y = 0; y < canvas.height; y += step) {
    for (let x = 0; x < canvas.width; x += step) {
      const i = (y * canvas.width + x) * 4;
      const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
      const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
      sum += luminance;
      sumSq += luminance * luminance;
      if (luminance < 105) darkPixels++;
      if (b > r * 1.08 && b > g * 1.05 && r > 70) purplePixels++;
      if (luminance < 125 && r < b * 1.25) candidates.push({ x, y });
    }
  }

  const samples = Math.ceil(canvas.width / step) * Math.ceil(canvas.height / step);
  const mean = sum / samples;
  const variance = Math.max(0, sumSq / samples - mean * mean);
  const contrast = Math.sqrt(variance);
  const darkRatio = darkPixels / samples;
  const purpleRatio = purplePixels / samples;
  const roughness = contrast / 85;

  const markers = clusterCandidates(candidates, canvas.width, canvas.height)
    .slice(0, 8)
    .map(marker => ({ ...marker, sx: marker.x / canvas.width, sy: marker.y / canvas.height }));

  const textureScore = Math.min(roughness, 1);
  const patternScore = Math.min(markers.length / 5, 1);
  const stainScore = Math.min(purpleRatio * 6, 1);
  const raw = 0.34 * textureScore + 0.38 * patternScore + 0.28 * stainScore;
  const confidence = darkRatio > 0.02
    ? Math.round(22 + raw * 68)
    : Math.round(8 + raw * 22);

  const positive = confidence >= 58;
  const quality = contrast > 28 && mean > 35 && mean < 225 ? "Good" : "Review";

  return {
    positive,
    confidence,
    patternCount: markers.length,
    quality,
    coverage: `${Math.min(99, Math.round(darkRatio * 220))}%`,
    markers,
    observations: [
        `Dark regions highlighted: ${markers.length || "none"}`,
        `Color and texture cue: ${stainScore > .45 ? "more noticeable" : "subtle"}`,
        `Image contrast looks ${contrast > 28 ? "clear" : "limited"}`
    ]
  };
}

function clusterCandidates(points, width, height) {
  if (!points.length) return [];
  const clusters = [];
  for (const point of points) {
    let nearest = null;
    let nearestDistance = Infinity;
    for (const cluster of clusters) {
      const dx = point.x - cluster.x;
      const dy = point.y - cluster.y;
      const distance = dx * dx + dy * dy;
      if (distance < nearestDistance) {
        nearest = cluster;
        nearestDistance = distance;
      }
    }
    if (!nearest || nearestDistance > 3600) {
      clusters.push({ x: point.x, y: point.y, count: 1 });
    } else {
      nearest.count++;
      nearest.x = (nearest.x * (nearest.count - 1) + point.x) / nearest.count;
      nearest.y = (nearest.y * (nearest.count - 1) + point.y) / nearest.count;
    }
  }
  return clusters
    .filter(cluster => cluster.count >= 2)
    .sort((a, b) => b.count - a.count)
    .map(cluster => ({
      x: cluster.x,
      y: cluster.y,
      radius: Math.min(18, 7 + cluster.count * 1.2)
    }));
}

async function drawMarkers(markers) {
  lastMarkers = markers;
  await new Promise(resolve => requestAnimationFrame(resolve));
  const ctx = overlay.getContext("2d");
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  const rect = imagePreview.getBoundingClientRect();
  overlay.width = rect.width;
  overlay.height = rect.height;
  ctx.clearRect(0, 0, overlay.width, overlay.height);

  const imageRatio = imagePreview.naturalWidth / imagePreview.naturalHeight;
  const boxRatio = rect.width / rect.height;
  let renderedWidth = rect.width;
  let renderedHeight = rect.height;
  let offsetX = 0;
  let offsetY = 0;
  if (imageRatio > boxRatio) {
    renderedHeight = rect.width / imageRatio;
    offsetY = (rect.height - renderedHeight) / 2;
  } else {
    renderedWidth = rect.height * imageRatio;
    offsetX = (rect.width - renderedWidth) / 2;
  }

  ctx.strokeStyle = "#62d5d1";
  ctx.lineWidth = 2;
  ctx.fillStyle = "rgba(98, 213, 209, 0.12)";
  markers.forEach(marker => {
    ctx.beginPath();
    ctx.arc(
      offsetX + marker.sx * renderedWidth,
      offsetY + marker.sy * renderedHeight,
      marker.radius,
      0,
      Math.PI * 2
    );
    ctx.fill();
    ctx.stroke();
  });
}

window.addEventListener("resize", () => {
  if (lastMarkers.length) drawMarkers(lastMarkers);
});

function showResults(analysis, elapsed) {
  emptyState.hidden = true;
  results.hidden = false;
  document.getElementById("resultTitle").textContent = analysis.positive
    ? "Patterns worth a closer look"
    : "No obvious regions flagged";
  document.getElementById("scoreValue").textContent = `${analysis.confidence}%`;
  document.getElementById("scoreRing").style.setProperty("--score", `${analysis.confidence * 3.6}deg`);
  document.getElementById("patternCount").textContent = analysis.patternCount;
  document.getElementById("qualityValue").textContent = analysis.quality;
  document.getElementById("coverageValue").textContent = analysis.coverage;
  document.getElementById("observations").innerHTML =
    analysis.observations.map(item => `<li>${item}</li>`).join("");
  analysisTime.textContent = `Completed in ${(elapsed / 1000).toFixed(1)} sec`;
}
