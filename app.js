// GitDeck Application Logic

// Global parsed data state
let gitCommits = [];
let gitStats = {
  totalCommits: 0,
  totalAdditions: 0,
  totalDeletions: 0,
  uniqueAuthors: 0,
  dateRange: { min: null, max: null }
};

// Chart instances
let contributionChart = null;
let churnChart = null;
let hotspotChart = null;

// Initialize app when DOM loads
document.addEventListener("DOMContentLoaded", () => {
  setupUploadHandlers();
  setupTabHandlers();
});

// Setup drag and drop for log file
function setupUploadHandlers() {
  const dropZone = document.getElementById("drop-zone");
  const fileInput = document.getElementById("file-input");
  const loadSampleBtn = document.getElementById("load-sample-btn");

  // Clicking drop zone opens file selector
  dropZone.addEventListener("click", () => fileInput.click());

  fileInput.addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (file) handleFile(file);
  });

  // Drag & Drop event listeners
  dropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropZone.classList.add("dragover");
  });

  dropZone.addEventListener("dragleave", () => {
    dropZone.classList.remove("dragover");
  });

  dropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropZone.classList.remove("dragover");
    const file = e.dataTransfer.files[0];
    if (file) handleFile(file);
  });

  // Load sample log button click
  loadSampleBtn.addEventListener("click", () => {
    loadSampleData();
  });
}

// Read log file contents
function handleFile(file) {
  if (file.type !== "text/plain" && !file.name.endsWith(".txt") && !file.name.endsWith(".log")) {
    showToast("⚠️ Please upload a plain text git log file (.txt or .log)");
    return;
  }

  const reader = new FileReader();
  reader.onload = function(e) {
    const content = e.target.result;
    parseGitLog(content);
  };
  reader.readAsText(file);
}

// Load and parse sample_gitlog.txt from server
async function loadSampleData() {
  try {
    const response = await fetch("sample_gitlog.txt");
    if (!response.ok) throw new Error("Could not fetch sample log");
    const text = await response.text();
    parseGitLog(text);
    showToast("⚡ Sample git log loaded successfully!");
  } catch (error) {
    console.error(error);
    showToast("❌ Error loading sample log. Make sure server is running.");
  }
}

// Parser: git log --numstat --date=iso
function parseGitLog(rawText) {
  // Normalize carriage returns
  const lines = rawText.replace(/\r\n/g, "\n").split("\n");
  const parsedCommits = [];
  let currentCommit = null;
  let isMessageMode = false;

  const commitRegex = /^commit ([0-9a-fA-F]{40})/;
  const authorRegex = /^Author:\s*(.*?)\s*<(.*?)>/;
  const dateRegex = /^Date:\s*(.+)/;
  const numstatRegex = /^(\d+|-)\s+(\d+|-)\s+(.+)$/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    
    // 1. Match commit hash
    const commitMatch = line.match(commitRegex);
    if (commitMatch) {
      if (currentCommit) {
        parsedCommits.push(currentCommit);
      }
      currentCommit = {
        hash: commitMatch[1],
        author: "",
        email: "",
        date: null,
        message: "",
        files: []
      };
      isMessageMode = false;
      continue;
    }

    if (!currentCommit) continue;

    // 2. Match Author details
    const authorMatch = line.match(authorRegex);
    if (authorMatch) {
      currentCommit.author = authorMatch[1].trim();
      currentCommit.email = authorMatch[2].trim().toLowerCase();
      continue;
    }

    // 3. Match Date
    const dateMatch = line.match(dateRegex);
    if (dateMatch) {
      currentCommit.date = new Date(dateMatch[1].trim());
      isMessageMode = true; // Message starts after date
      continue;
    }

    // 4. File Churn lines (--numstat)
    const fileMatch = line.match(numstatRegex);
    if (fileMatch) {
      isMessageMode = false;
      const additions = fileMatch[1] === "-" ? 0 : parseInt(fileMatch[1]);
      const deletions = fileMatch[2] === "-" ? 0 : parseInt(fileMatch[2]);
      const filePath = fileMatch[3].trim();
      
      currentCommit.files.push({
        path: filePath,
        additions,
        deletions
      });
      continue;
    }

    // 5. Build commit message
    if (isMessageMode && line.startsWith("    ")) {
      const msg = line.substring(4).trim();
      if (msg) {
        currentCommit.message = currentCommit.message 
          ? currentCommit.message + "\n" + msg 
          : msg;
      }
    }
  }

  // Push final commit
  if (currentCommit) {
    parsedCommits.push(currentCommit);
  }

  if (parsedCommits.length === 0) {
    showToast("⚠️ Could not parse any valid commits. Check log format.");
    return;
  }

  gitCommits = parsedCommits;
  processAnalytics();
}

// Aggregations and Metric calculations
function processAnalytics() {
  let totalAdd = 0;
  let totalDel = 0;
  const authorsSet = new Set();
  let minDate = null;
  let maxDate = null;

  gitCommits.forEach(commit => {
    if (commit.email) authorsSet.add(commit.email);
    
    if (commit.date) {
      const time = commit.date.getTime();
      if (!minDate || time < minDate) minDate = time;
      if (!maxDate || time > maxDate) maxDate = time;
    }

    commit.files.forEach(f => {
      totalAdd += f.additions;
      totalDel += f.deletions;
    });
  });

  gitStats = {
    totalCommits: gitCommits.length,
    totalAdditions: totalAdd,
    totalDeletions: totalDel,
    uniqueAuthors: authorsSet.size,
    dateRange: {
      min: minDate ? new Date(minDate) : null,
      max: maxDate ? new Date(maxDate) : null
    }
  };

  // Render Dashboard
  renderKpiCards();
  
  // Show tabs and hide intro block
  document.getElementById("intro-container").style.display = "none";
  document.getElementById("kpi-section").classList.add("active");
  document.getElementById("dashboard-deck").classList.add("active");

  // Activate default first tab
  switchTab("tab-contributions");
}

// KPI Dashboard Card UI Render
function renderKpiCards() {
  document.getElementById("kpi-commits").textContent = gitStats.totalCommits.toLocaleString();
  document.getElementById("kpi-additions").textContent = `+${gitStats.totalAdditions.toLocaleString()}`;
  document.getElementById("kpi-deletions").textContent = `-${gitStats.totalDeletions.toLocaleString()}`;
  document.getElementById("kpi-authors").textContent = gitStats.uniqueAuthors;

  // Format date range text
  const dateText = gitStats.dateRange.min && gitStats.dateRange.max
    ? `${gitStats.dateRange.min.toLocaleDateString(undefined, {month:'short', day:'numeric'})} - ${gitStats.dateRange.max.toLocaleDateString(undefined, {month:'short', day:'numeric', year:'numeric'})}`
    : "N/A";
  document.getElementById("kpi-range").textContent = dateText;
}

// Tab navigation system
function setupTabHandlers() {
  document.querySelectorAll(".deck-tab").forEach(tab => {
    tab.addEventListener("click", () => {
      switchTab(tab.id);
    });
  });
}

function switchTab(tabId) {
  // Toggle tab headers
  document.querySelectorAll(".deck-tab").forEach(tab => {
    if (tab.id === tabId) {
      tab.classList.add("active");
    } else {
      tab.classList.remove("active");
    }
  });

  // Toggle tab panels
  const panelId = tabId.replace("tab-", "panel-");
  document.querySelectorAll(".deck-panel").forEach(panel => {
    if (panel.id === panelId) {
      panel.classList.add("active");
    } else {
      panel.classList.remove("active");
    }
  });

  // Render specific tab dashboard visualizations
  if (panelId === "panel-contributions") {
    renderContributions();
  } else if (panelId === "panel-churn") {
    renderCodeChurn();
  } else if (panelId === "panel-hotspots") {
    renderFileHotspots();
  } else if (panelId === "panel-punchcard") {
    renderPunchCard();
  } else if (panelId === "panel-diagnostics") {
    renderDiagnostics();
  }
}

// Tab 1: Contributions Render
function renderContributions() {
  const authorData = {};

  gitCommits.forEach(commit => {
    const email = commit.email || "unknown";
    const name = commit.author || "Unknown Developer";
    
    if (!authorData[email]) {
      authorData[email] = { name, commits: 0, additions: 0, deletions: 0 };
    }
    authorData[email].commits += 1;
    commit.files.forEach(f => {
      authorData[email].additions += f.additions;
      authorData[email].deletions += f.deletions;
    });
  });

  const sortedAuthors = Object.keys(authorData)
    .map(email => ({ email, ...authorData[email] }))
    .sort((a, b) => b.commits - a.commits);

  // Render Table list
  const tbody = document.getElementById("contributions-table-body");
  tbody.innerHTML = "";

  sortedAuthors.forEach(author => {
    const tr = document.createElement("tr");
    const commitPercent = Math.round((author.commits / gitStats.totalCommits) * 100);
    
    tr.innerHTML = `
      <td style="font-family: var(--font-sans); font-weight: 500;">
        ${author.name}<br>
        <span style="font-size: 0.75rem; color: var(--text-muted); font-family: var(--font-mono);">${author.email}</span>
      </td>
      <td>${author.commits} <span style="font-size: 0.75rem; color: var(--text-muted);">(${commitPercent}%)</span></td>
      <td><span class="badge-pill addition">+${author.additions.toLocaleString()}</span></td>
      <td><span class="badge-pill deletion">-${author.deletions.toLocaleString()}</span></td>
    `;
    tbody.appendChild(tr);
  });

  // Render Chart
  const ctx = document.getElementById("contributions-chart").getContext("2d");
  if (contributionChart) contributionChart.destroy();

  contributionChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: sortedAuthors.map(a => a.name.split(" ")[0]),
      datasets: [
        {
          label: 'Commits',
          data: sortedAuthors.map(a => a.commits),
          backgroundColor: 'rgba(102, 252, 241, 0.6)',
          borderColor: '#66fcf1',
          borderWidth: 1.5,
          borderRadius: 6
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#11141c',
          titleFont: { family: 'Space Grotesk', weight: 'bold' },
          bodyFont: { family: 'JetBrains Mono' },
          borderColor: 'rgba(255, 255, 255, 0.08)',
          borderWidth: 1
        }
      },
      scales: {
        x: { ticks: { color: '#94a3b8', font: { family: 'Space Grotesk' } }, grid: { display: false } },
        y: { ticks: { color: '#94a3b8', font: { family: 'JetBrains Mono' } }, grid: { color: 'rgba(255,255,255,0.04)' } }
      }
    }
  });
}

// Tab 2: Code Churn Render
function renderCodeChurn() {
  const dailyData = {};

  gitCommits.forEach(commit => {
    if (!commit.date) return;
    const dateStr = commit.date.toISOString().substring(0, 10); // YYYY-MM-DD
    
    if (!dailyData[dateStr]) {
      dailyData[dateStr] = { additions: 0, deletions: 0, commits: 0 };
    }
    
    dailyData[dateStr].commits += 1;
    commit.files.forEach(f => {
      dailyData[dateStr].additions += f.additions;
      dailyData[dateStr].deletions += f.deletions;
    });
  });

  const sortedDates = Object.keys(dailyData).sort();

  const ctx = document.getElementById("churn-chart").getContext("2d");
  if (churnChart) churnChart.destroy();

  churnChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: sortedDates.map(d => {
        // Format YYYY-MM-DD to "Jun 1"
        const date = new Date(d);
        return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
      }),
      datasets: [
        {
          label: 'Additions (+)',
          data: sortedDates.map(d => dailyData[d].additions),
          borderColor: '#00d4aa',
          backgroundColor: 'rgba(0, 212, 170, 0.05)',
          fill: true,
          tension: 0.3,
          borderWidth: 2
        },
        {
          label: 'Deletions (-)',
          data: sortedDates.map(d => dailyData[d].deletions),
          borderColor: '#ff4a4a',
          backgroundColor: 'rgba(255, 74, 74, 0.05)',
          fill: true,
          tension: 0.3,
          borderWidth: 2
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: '#94a3b8', font: { family: 'Space Grotesk' } } },
        tooltip: {
          backgroundColor: '#11141c',
          titleFont: { family: 'Space Grotesk', weight: 'bold' },
          bodyFont: { family: 'JetBrains Mono' },
          borderColor: 'rgba(255, 255, 255, 0.08)',
          borderWidth: 1
        }
      },
      scales: {
        x: { ticks: { color: '#94a3b8', font: { family: 'Space Grotesk' } }, grid: { display: false } },
        y: { ticks: { color: '#94a3b8', font: { family: 'JetBrains Mono' } }, grid: { color: 'rgba(255,255,255,0.04)' } }
      }
    }
  });
}

// Tab 3: File Hotspots Render
function renderFileHotspots() {
  const fileData = {};

  gitCommits.forEach(commit => {
    commit.files.forEach(f => {
      if (!fileData[f.path]) {
        fileData[f.path] = { touches: 0, additions: 0, deletions: 0 };
      }
      fileData[f.path].touches += 1;
      fileData[f.path].additions += f.additions;
      fileData[f.path].deletions += f.deletions;
    });
  });

  const sortedFiles = Object.keys(fileData)
    .map(path => ({ path, ...fileData[path] }))
    .sort((a, b) => b.touches - a.touches);

  const top10 = sortedFiles.slice(0, 10);

  // Render Table
  const tbody = document.getElementById("hotspots-table-body");
  tbody.innerHTML = "";

  sortedFiles.slice(0, 15).forEach(file => {
    const tr = document.createElement("tr");
    
    // Highlight paths
    const pathParts = file.path.split("/");
    const filename = pathParts.pop();
    const directory = pathParts.join("/");

    tr.innerHTML = `
      <td style="font-family: var(--font-sans); text-align: left;">
        <span style="color: var(--text-secondary); font-size: 0.8rem; font-family: var(--font-mono);">${directory ? directory + '/' : ''}</span><b style="font-family: var(--font-mono); font-size: 0.85rem; color: var(--text-primary);">${filename}</b>
      </td>
      <td><span style="color: var(--primary); font-weight: bold;">${file.touches}</span></td>
      <td><span class="badge-pill addition">+${file.additions.toLocaleString()}</span></td>
      <td><span class="badge-pill deletion">-${file.deletions.toLocaleString()}</span></td>
    `;
    tbody.appendChild(tr);
  });

  // Render Chart
  const ctx = document.getElementById("hotspots-chart").getContext("2d");
  if (hotspotChart) hotspotChart.destroy();

  hotspotChart = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: top10.map(f => f.path.split("/").pop()), // Get only file basename
      datasets: [
        {
          label: 'File Touches',
          data: top10.map(f => f.touches),
          backgroundColor: 'rgba(79, 110, 247, 0.6)',
          borderColor: '#4f6ef7',
          borderWidth: 1.5,
          borderRadius: 6
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: 'y', // Horizontal bar chart
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#11141c',
          titleFont: { family: 'Space Grotesk', weight: 'bold' },
          bodyFont: { family: 'JetBrains Mono' },
          borderColor: 'rgba(255, 255, 255, 0.08)',
          borderWidth: 1
        }
      },
      scales: {
        x: { ticks: { color: '#94a3b8', font: { family: 'JetBrains Mono' } }, grid: { color: 'rgba(255,255,255,0.04)' } },
        y: { ticks: { color: '#94a3b8', font: { family: 'Space Grotesk' } }, grid: { display: false } }
      }
    }
  });
}

// Tab 4: Punch Card Heatmap Render
function renderPunchCard() {
  const punchCardData = Array(7).fill(0).map(() => Array(24).fill(0));
  let maxCommits = 0;

  gitCommits.forEach(commit => {
    if (!commit.date) return;
    const day = commit.date.getDay(); // 0 (Sunday) to 6 (Saturday)
    const hour = commit.date.getHours(); // 0 to 23
    punchCardData[day][hour] += 1;
    if (punchCardData[day][hour] > maxCommits) {
      maxCommits = punchCardData[day][hour];
    }
  });

  const daysLabel = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const gridContainer = document.getElementById("punchcard-grid-container");
  gridContainer.innerHTML = "";

  // 1. Render Hours Header
  const emptyCorner = document.createElement("div");
  emptyCorner.className = "punch-card-header";
  gridContainer.appendChild(emptyCorner);

  for (let hour = 0; hour < 24; hour++) {
    const hourHeader = document.createElement("div");
    hourHeader.className = "punch-card-header";
    // Show 12 AM, 6 AM, 12 PM, 6 PM etc.
    if (hour === 0) hourHeader.textContent = "12a";
    else if (hour === 12) hourHeader.textContent = "12p";
    else if (hour % 6 === 0) hourHeader.textContent = `${hour > 12 ? hour - 12 : hour}${hour >= 12 ? 'p' : 'a'}`;
    else hourHeader.textContent = "";
    gridContainer.appendChild(hourHeader);
  }

  // 2. Render Rows (Day of Week + Cells)
  for (let day = 0; day < 7; day++) {
    const dayLabel = document.createElement("div");
    dayLabel.className = "punch-card-label";
    dayLabel.textContent = daysLabel[day];
    gridContainer.appendChild(dayLabel);

    for (let hour = 0; hour < 24; hour++) {
      const cellWrapper = document.createElement("div");
      cellWrapper.className = "punch-card-cell-wrapper";

      const bubbleCount = punchCardData[day][hour];
      
      if (bubbleCount > 0) {
        const bubble = document.createElement("div");
        bubble.className = "punch-card-bubble";
        
        // Calculate bubble size ratio (scale size up to 100%)
        const scale = maxCommits > 0 ? (bubbleCount / maxCommits) * 100 : 0;
        
        // Ensure small values are at least 15% size to remain visible
        const finalScale = Math.max(15, scale);
        bubble.style.width = `${finalScale}%`;
        bubble.style.height = `${finalScale}%`;
        
        // Add detailed tooltip text
        bubble.title = `${daysLabel[day]} ${hour}:00 - ${bubbleCount} ${bubbleCount === 1 ? 'commit' : 'commits'}`;

        cellWrapper.appendChild(bubble);
      }

      gridContainer.appendChild(cellWrapper);
    }
  }
}

// Tab 5: Health Report Heuristic AI diagnostics
function renderDiagnostics() {
  const authorCommits = {};
  const fileTouches = {};
  let weekendLateCommits = 0;
  let regularCommits = 0;

  gitCommits.forEach(commit => {
    // 1. Author counts
    const email = commit.email || "unknown";
    authorCommits[email] = (authorCommits[email] || 0) + 1;

    // 2. Churn files
    commit.files.forEach(f => {
      fileTouches[f.path] = (fileTouches[f.path] || 0) + 1;
    });

    // 3. Time checking
    if (commit.date) {
      const hour = commit.date.getHours();
      const day = commit.date.getDay();
      
      const isWeekend = (day === 0 || day === 6);
      const isLateNight = (hour >= 21 || hour < 5); // 9pm - 5am

      if (isWeekend || isLateNight) {
        weekendLateCommits += 1;
      } else {
        regularCommits += 1;
      }
    }
  });

  // --- 1. Bus / Truck Factor Heuristics ---
  const sortedEmails = Object.keys(authorCommits).sort((a, b) => authorCommits[b] - authorCommits[a]);
  const primaryEmail = sortedEmails[0];
  const primaryName = gitCommits.find(c => c.email === primaryEmail)?.author || primaryEmail;
  const primaryCount = authorCommits[primaryEmail] || 0;
  const primaryPercent = gitCommits.length > 0 ? Math.round((primaryCount / gitCommits.length) * 100) : 0;

  let busStatus = "success";
  let busStatusText = "Healthy (Distributed Knowledge)";
  let busDesc = "Knowledge is distributed across multiple contributors. No single developer dominates the code history.";
  let busRec = "Continue current peer-review practices to ensure codebase familiarity.";

  if (primaryPercent > 70) {
    busStatus = "danger";
    busStatusText = "Critical (High Contributor Lock-In)";
    busDesc = `A single contributor (${primaryName}) accounts for ${primaryPercent}% of all commits. If this engineer leaves, the project face significant knowledge loss.`;
    busRec = "Prioritize structured knowledge transfer, pair programming, and document complex modules.";
  } else if (primaryPercent > 50) {
    busStatus = "warning";
    busStatusText = "Warning (Moderate Dependency)";
    busDesc = `${primaryName} contributes ${primaryPercent}% of the project commits. Some modules may be known only by them.`;
    busRec = "Encourage other developers to review and participate in core architectural modules.";
  }

  updateHealthCard("health-bus", busStatus, busStatusText, busDesc, `Primary Owner: ${primaryName} (${primaryPercent}% commits)`, busRec);

  // --- 2. Codebase Refactoring & Stability ---
  const sortedFiles = Object.keys(fileTouches)
    .map(p => ({ path: p, count: fileTouches[p] }))
    .sort((a, b) => b.count - a.count);
    
  const coreHotspot = sortedFiles[0];
  const hotspotCount = coreHotspot ? coreHotspot.count : 0;

  let stabilityStatus = "success";
  let stabilityStatusText = "Stable Architecture";
  let stabilityDesc = "Code changes are distributed uniformly across files, indicating solid decoupling and clear file single-responsibilities.";
  let stabilityRec = "Maintain modular coding practices and write focused helper units.";

  if (hotspotCount > 8) {
    stabilityStatus = "danger";
    stabilityStatusText = "Critical (Highly Coupled Hotspots)";
    stabilityDesc = `The file "${coreHotspot.path}" was modified in ${hotspotCount} different commits. This indicates high coupling; it is a bottleneck file prone to merge conflicts and regressions.`;
    stabilityRec = `Break down "${coreHotspot.path.split('/').pop()}" into smaller components or utility helpers to decouple dependencies.`;
  } else if (hotspotCount > 5) {
    stabilityStatus = "warning";
    stabilityStatusText = "Warning (Emerging Bottlenecks)";
    stabilityDesc = `Multiple files, notably "${coreHotspot.path}", are touched frequently. This suggests potential module inflation.`;
    stabilityRec = "Monitor files with rising touch rates and look for opportunities to refactor early.";
  }

  updateHealthCard("health-stability", stabilityStatus, stabilityStatusText, stabilityDesc, `Top Hotspot: ${coreHotspot ? coreHotspot.path : 'None'} (${hotspotCount} touches)`, stabilityRec);

  // --- 3. Work Rhythm & Crunch hours ---
  const totalCommitsWithDates = weekendLateCommits + regularCommits;
  const crunchPercent = totalCommitsWithDates > 0 ? Math.round((weekendLateCommits / totalCommitsWithDates) * 100) : 0;

  let rhythmStatus = "success";
  let rhythmStatusText = "Sustainable Cadence";
  let rhythmDesc = `Commits are clustered during standard working hours (${100 - crunchPercent}%). Development speed is consistent without burnout patterns.`;
  let rhythmRec = "Maintain current work schedules and avoid introducing unrealistic sprints.";

  if (crunchPercent > 40) {
    rhythmStatus = "danger";
    rhythmStatusText = "Severe Crunch Activity";
    rhythmDesc = `${crunchPercent}% of commits occur during late nights (9 PM - 5 AM) or weekends. This suggests heavy overtime workloads and immediate burnout risks.`;
    rhythmRec = "Evaluate current sprint schedules, adjust deadlines, and check on dev bandwidth.";
  } else if (crunchPercent > 20) {
    rhythmStatus = "warning";
    rhythmStatusText = "Moderate Crunch Pattern";
    rhythmDesc = `${crunchPercent}% of commits are submitted outside core hours. This might show occasional sprint pressures or distributed timezone setups.`;
    rhythmRec = "Ensure crunching is temporary and doesn't become a default culture.";
  }

  updateHealthCard("health-rhythm", rhythmStatus, rhythmStatusText, rhythmDesc, `Overtime Commits: ${crunchPercent}%`, rhythmRec);
}

// Update text and classes on health diagnostic cards
function updateHealthCard(cardId, status, statusText, description, impactValue, recommendation) {
  const card = document.getElementById(cardId);
  
  // Clear old classes
  card.className = `health-card glass-panel ${status}`;
  
  card.querySelector(".health-status-tag").textContent = statusText;
  card.querySelector(".health-card-body p").textContent = description;
  card.querySelector(".health-impact-value").textContent = impactValue;
  card.querySelector(".health-rec-text").textContent = recommendation;
}

// Toast Notifier
function showToast(message) {
  const toast = document.getElementById("toast");
  const toastMsg = toast.querySelector(".toast-message");
  
  toastMsg.textContent = message;
  toast.classList.add("active");
  
  if (toast.timeoutId) {
    clearTimeout(toast.timeoutId);
  }
  
  toast.timeoutId = setTimeout(() => {
    toast.classList.remove("active");
  }, 4000);
}
