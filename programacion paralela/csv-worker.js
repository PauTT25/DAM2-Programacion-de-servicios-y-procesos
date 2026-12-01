"use strict";

self.onmessage = ({ data }) => {
  try {
    const { headers, rows } = data;
    const columns = headers.map(() => ({
      filled: 0,
      numericCount: 0,
      sum: 0,
      min: Infinity,
      max: -Infinity,
      frequencies: new Map()
    }));

    for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
      const row = rows[rowIndex];
      for (let columnIndex = 0; columnIndex < columns.length; columnIndex += 1) {
        const value = row[columnIndex] || "";
        if (value === "") continue;

        const column = columns[columnIndex];
        column.filled += 1;
        const numericValue = Number(value);
        if (Number.isFinite(numericValue)) {
          column.numericCount += 1;
          column.sum += numericValue;
          column.min = Math.min(column.min, numericValue);
          column.max = Math.max(column.max, numericValue);
        }
        column.frequencies.set(value, (column.frequencies.get(value) || 0) + 1);
      }

      if ((rowIndex + 1) % 5000 === 0) {
        self.postMessage({ type: "progress", processed: 5000 });
      }
    }

    const aggregate = columns.map((column) => ({
      filled: column.filled,
      numericCount: column.numericCount,
      sum: column.sum,
      min: column.min,
      max: column.max,
      frequencies: Array.from(column.frequencies.entries())
    }));
    self.postMessage({ type: "done", aggregate });
  } catch (error) {
    self.postMessage({ type: "error", message: error.message || "Error procesando los datos del CSV." });
  }
};
