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
let selectedFile = null;
let lastMarkers = [];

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
  selectedFile = file;
  const reader = new FileReader();
  reader.onerror = () => showUploadError("The image could not be read.");
  reader.onload = event => {
    imagePreview.onload = () => {
      uploadPrompt.hidden = true;
      previewWrap.hidden = false;
      analyzeButton.disabled = false;
      resetButton.hidden = false;
      emptyState.hidden = false;
      results.hidden = true;
      overlay.width = imagePreview.clientWidth;
      overlay.height = imagePreview.clientHeight;
      lastMarkers = [];
      fileInput.value = "";
    };
    imagePreview.src = event.target.result;
  };
  reader.readAsDataURL(file);
}

function showUploadError(message) {
  uploadError.textContent = message;
  uploadError.hidden = false;
}

resetButton.addEventListener("click", resetWorkspace);

function resetWorkspace() {
  selectedFile = null;
  lastMarkers = [];
  fileInput.value = "";
  imagePreview.removeAttribute("src");
  uploadPrompt.hidden = false;
  previewWrap.hidden = true;
  analyzeButton.disabled = true;
  analyzeButton.querySelector("span").textContent = "Show demo analysis";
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
  analyzeButton.disabled = true;
  analyzeButton.querySelector("span").textContent = "Analyzing...";
  analyzeButton.setAttribute("aria-busy", "true");
  const started = performance.now();

  await new Promise(resolve => setTimeout(resolve, 750));
  const analysis = analyzeImage(imagePreview);
  await drawMarkers(analysis.markers);
  showResults(analysis, performance.now() - started);

  analyzeButton.disabled = false;
  analyzeButton.querySelector("span").textContent = "Show demo analysis again";
  analyzeButton.removeAttribute("aria-busy");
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
