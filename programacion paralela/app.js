"use strict";

const fileInput = document.querySelector("#csv-file");
const delimiterSelect = document.querySelector("#delimiter");
const workerSelect = document.querySelector("#worker-count");
const analyzeButton = document.querySelector("#analyze");
const statusElement = document.querySelector("#status");
const outputElement = document.querySelector("#output");
const summaryElement = document.querySelector("#summary");
const resultsElement = document.querySelector("#results");

const availableWorkers = Math.min(navigator.hardwareConcurrency || 4, 8);
for (let count = 1; count <= availableWorkers; count += 1) {
  const option = document.createElement("option");
  option.value = String(count);
  option.textContent = `${count} ${count === 1 ? "worker" : "workers"}`;
  workerSelect.append(option);
}
workerSelect.value = String(availableWorkers);

analyzeButton.addEventListener("click", async () => {
  const file = fileInput.files[0];
  if (!file) {
    setStatus("Selecciona un archivo CSV antes de iniciar el análisis.", true);
    return;
  }

  analyzeButton.disabled = true;
  outputElement.hidden = true;
  setStatus("Leyendo y preparando el CSV…");
  const startedAt = performance.now();

  try {
    const text = await file.text();
    const { headers, rows } = parseCsv(text, delimiterSelect.value);
    if (headers.length === 0 || rows.length === 0) {
      throw new Error("El archivo debe contener una cabecera y al menos una fila de datos.");
    }

    const workerCount = Math.min(Number(workerSelect.value), rows.length);
    setStatus(`Procesando ${formatNumber(rows.length)} filas con ${workerCount} ${workerCount === 1 ? "worker" : "workers"}…`);
    const aggregates = await processInWorkers(headers, rows, workerCount, (processed) => {
      setStatus(`Procesando filas: ${formatNumber(processed)} de ${formatNumber(rows.length)}…`);
    });

    const elapsed = (performance.now() - startedAt) / 1000;
    renderResults(headers, aggregates, rows.length, workerCount, elapsed);
    setStatus("Análisis completado.");
  } catch (error) {
    setStatus(error.message || "No se pudo analizar el archivo.", true);
  } finally {
    analyzeButton.disabled = false;
  }
});

function setStatus(message, isError = false) {
  statusElement.textContent = message;
  statusElement.classList.toggle("error", isError);
}

function parseCsv(text, requestedDelimiter) {
  const cleanedText = text.replace(/^\uFEFF/, "");
  const delimiter = requestedDelimiter === "auto"
    ? detectDelimiter(cleanedText)
    : requestedDelimiter;
  const records = [];
  let record = [];
  let field = "";
  let insideQuotes = false;

  for (let index = 0; index < cleanedText.length; index += 1) {
    const character = cleanedText[index];

    if (insideQuotes) {
      if (character === '"' && cleanedText[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (character === '"') {
        insideQuotes = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field.length === 0) {
      insideQuotes = true;
    } else if (character === delimiter) {
      record.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && cleanedText[index + 1] === "\n") index += 1;
      record.push(field);
      if (record.some((value) => value.trim() !== "")) records.push(record);
      record = [];
      field = "";
    } else {
      field += character;
    }
  }

  if (insideQuotes) throw new Error("El CSV contiene un campo entrecomillado sin cerrar.");
  record.push(field);
  if (record.some((value) => value.trim() !== "")) records.push(record);
  if (records.length === 0) return { headers: [], rows: [] };

  let width = 0;
  records.forEach((item) => {
    width = Math.max(width, item.length);
  });
  const headers = Array.from({ length: width }, (_, index) => {
    const label = (records[0][index] || "").trim();
    return label || `Columna ${index + 1}`;
  });
  const rows = records.slice(1).map((item) =>
    Array.from({ length: width }, (_, index) => (item[index] || "").trim())
  );
  return { headers, rows };
}

function detectDelimiter(text) {
  const candidates = [",", ";", "\t"];
  let quoted = false;
  const counts = new Map(candidates.map((candidate) => [candidate, 0]));

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '"' && text[index + 1] === '"' && quoted) {
      index += 1;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (!quoted && (character === "\n" || character === "\r")) {
      break;
    } else if (!quoted && counts.has(character)) {
      counts.set(character, counts.get(character) + 1);
    }
  }

  return candidates.reduce((best, candidate) =>
    counts.get(candidate) > counts.get(best) ? candidate : best
  , candidates[0]);
}

function processInWorkers(headers, rows, workerCount, onProgress) {
  return new Promise((resolve, reject) => {
    const workers = [];
    const aggregates = [];
    let completed = 0;
    let processed = 0;
    let settled = false;

    function stopWorkers() {
      workers.forEach((worker) => worker.terminate());
    }

    function fail(error) {
      if (settled) return;
      settled = true;
      stopWorkers();
      reject(error);
    }

    for (let index = 0; index < workerCount; index += 1) {
      const start = Math.floor((rows.length * index) / workerCount);
      const end = Math.floor((rows.length * (index + 1)) / workerCount);
      const worker = new Worker("csv-worker.js");
      workers.push(worker);
      worker.onmessage = ({ data }) => {
        if (data.type === "progress") {
          processed += data.processed;
          onProgress(processed);
          return;
        }
        if (data.type === "error") {
          fail(new Error(data.message));
          return;
        }
        aggregates[index] = data.aggregate;
        completed += 1;
        if (completed === workerCount) {
          settled = true;
          stopWorkers();
          resolve(mergeAggregates(aggregates));
        }
      };
      worker.onerror = (event) => {
        event.preventDefault();
        fail(new Error("No se pudo iniciar un Web Worker. Ejecuta la aplicación desde un servidor local; consulta el README."));
      };
      worker.postMessage({ headers, rows: rows.slice(start, end) });
    }
  });
}

function mergeAggregates(aggregates) {
  const merged = aggregates[0].map(() => ({
    filled: 0,
    numericCount: 0,
    sum: 0,
    min: Infinity,
    max: -Infinity,
    frequencies: new Map()
  }));

  aggregates.forEach((aggregate) => {
    aggregate.forEach((column, index) => {
      const target = merged[index];
      target.filled += column.filled;
      target.numericCount += column.numericCount;
      target.sum += column.sum;
      target.min = Math.min(target.min, column.min);
      target.max = Math.max(target.max, column.max);
      column.frequencies.forEach(([value, count]) => {
        target.frequencies.set(value, (target.frequencies.get(value) || 0) + count);
      });
    });
  });

  return merged;
}

function renderResults(headers, aggregates, rowCount, workerCount, elapsed) {
  summaryElement.replaceChildren(
    createMetric("Filas analizadas", formatNumber(rowCount)),
    createMetric("Workers utilizados", String(workerCount)),
    createMetric("Tiempo total", `${elapsed.toFixed(2)} s`)
  );
  resultsElement.replaceChildren();

  aggregates.forEach((column, index) => {
    const card = document.createElement("article");
    card.className = "column-card";
    const title = document.createElement("h3");
    title.textContent = headers[index];
    const isNumeric = column.filled > 0 && column.numericCount === column.filled;
    const badge = document.createElement("span");
    badge.className = "badge";
    badge.textContent = column.filled === 0 ? "Sin datos" : isNumeric ? "Numérica" : "Texto";
    const details = document.createElement("dl");
    const entries = column.filled === 0
      ? [["Valores vacíos", formatNumber(rowCount)]]
      : isNumeric
        ? [
            ["Valores", formatNumber(column.filled)],
            ["Mínimo", formatNumber(column.min)],
            ["Máximo", formatNumber(column.max)],
            ["Media", formatNumber(column.sum / column.numericCount)]
          ]
        : [
            ["Valores", formatNumber(column.filled)],
            ["Distintos", formatNumber(column.frequencies.size)],
            ["Más frecuentes", topValues(column.frequencies)]
          ];

    entries.forEach(([label, value]) => {
      const term = document.createElement("dt");
      const description = document.createElement("dd");
      term.textContent = label;
      description.textContent = value;
      details.append(term, description);
    });
    card.append(title, badge, details);
    resultsElement.append(card);
  });

  outputElement.hidden = false;
}

function createMetric(label, value) {
  const element = document.createElement("div");
  element.className = "metric";
  const caption = document.createElement("span");
  const result = document.createElement("strong");
  caption.textContent = label;
  result.textContent = value;
  element.append(caption, result);
  return element;
}

function topValues(frequencies) {
  const sorted = Array.from(frequencies.entries())
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, 5);
  return sorted.map(([value, count]) => `${value} (${formatNumber(count)})`).join(", ");
}

function formatNumber(value) {
  return new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2 }).format(value);
}
