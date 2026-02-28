import Papa from "papaparse";

export const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
export const MONTH_INDEX = Object.fromEntries(MONTHS.map((m, i) => [m, i + 1]));

export function clean(v) {
  return String(v ?? "")
    .replace(/\uFEFF/g, "")
    .replace(/ï»¿/g, "")
    .replace(/âš /g, "⚠")
    .trim();
}

export function num(v) {
  const s = clean(v).replace(/[%,$]/g, "").replace(/[^0-9.+\-eE]/g, "");
  if (!s) return 0;
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

export function normalizeHeader(v) {
  return clean(v).toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function normalizeMonth(v) {
  const raw = clean(v);
  if (!raw) return "";
  const i = MONTHS.findIndex((m) => m.slice(0, 3).toLowerCase() === raw.slice(0, 3).toLowerCase());
  return i >= 0 ? MONTHS[i] : raw;
}

export function normalizeDisease(v) {
  const d = clean(v);
  return d.toLowerCase() === "japanese encephalitis" ? "JE" : d;
}

export function riskLabel(v) {
  const s = clean(v).toUpperCase();
  if (s.includes("OUTBREAK") || s.includes("CRITICAL") || s.includes("HIGH")) return "High";
  if (s.includes("MODERATE")) return "Moderate";
  return "Low";
}

function parseRows(text) {
  return Papa.parse(String(text || ""), { skipEmptyLines: false }).data || [];
}

function parseObjects(text) {
  return Papa.parse(String(text || ""), { header: true, skipEmptyLines: true }).data || [];
}

function rowEmpty(row = []) {
  return row.every((x) => clean(x) === "");
}

function indexMap(header = []) {
  const map = {};
  header.forEach((c, i) => {
    const k = normalizeHeader(c);
    if (k && map[k] === undefined) map[k] = i;
  });
  return map;
}

function readAny(row, map, keys) {
  for (const k of keys) {
    const idx = map[k];
    if (idx !== undefined) return row[idx];
  }
  return "";
}

export function classifyCsv(name, text) {
  const lines = String(text || "").split(/\r?\n/);
  const first = clean(lines[0]).toLowerCase();
  const second = clean(lines[1]).toLowerCase();
  const file = clean(name).toLowerCase();

  const isDiseaseMaster = file.includes("disease_master") || first.startsWith("disease,active,form_type");
  const isPForecast = file.includes("p_forecast") || (first.startsWith("disease selector") && (first.includes("scenario growth") || second.includes("target annual cases")));
  const isLForecast = file.includes("l_forecast") || (first.startsWith("disease selector") && !isPForecast);
  const isTesting = file.includes("testing_technique_dashboard") || first.startsWith("disease,district,year");
  const isTechLong = file.includes("tech_long") || first.startsWith("disease,district,month,year,test_technique");
  const isPMaster = file.includes("p_masterdata") || (first.startsWith("disease,district,month,year") && first.includes("cases") && first.includes("deaths"));
  const isLMaster = file.includes("l_masterdata") || (first.startsWith("disease,district,month,year") && (first.includes("total_samples") || first.includes("total positive")));

  return { isDiseaseMaster, isPForecast, isLForecast, isTesting, isTechLong, isPMaster, isLMaster };
}

export function parseDiseaseMaster(text) {
  return parseObjects(text)
    .map((r) => ({
      disease: normalizeDisease(r.Disease),
      active: clean(r.Active).toLowerCase() === "yes",
      formType: clean(r.Form_Type || "P + L") || "P + L",
      forecastEnabled: clean(r.Forecast_Enabled).toLowerCase() === "yes",
    }))
    .filter((r) => r.disease);
}

export function parsePMaster(text) {
  return parseObjects(text)
    .map((r) => ({
      disease: normalizeDisease(r.Disease), district: clean(r.District), month: normalizeMonth(r.Month), year: num(r.Year),
      cases: num(r.Cases), deaths: num(r.Deaths),
    }))
    .filter((r) => r.disease && r.district && r.month && r.year);
}

export function parseLMaster(text) {
  return parseObjects(text)
    .map((r) => ({
      disease: normalizeDisease(r.Disease), district: clean(r.District), month: normalizeMonth(r.Month), year: num(r.Year),
      totalSamples: num(r.Total_Samples ?? r.TotalSamples), totalPositive: num(r.Total_Positive ?? r.TotalPositive),
    }))
    .filter((r) => r.disease && r.district && r.month && r.year);
}
export function parsePForecast(text) {
  const rows = parseRows(text).map((r) => r.map(clean));
  let disease = "";
  let scenarioGrowth = 0;
  const scenarioRows = [];
  const districtRows = [];

  rows.forEach((r) => {
    if (normalizeHeader(r[0]).includes("diseaseselector")) disease = normalizeDisease(r[1]);
    if (normalizeHeader(r[3]).includes("scenariogrowth")) scenarioGrowth = num(r[4]);
  });

  let i = 0;
  while (i < rows.length) {
    const row = rows[i];
    const row0 = normalizeHeader(row[0]);

    if (row0 === "month" && row.some((c) => normalizeHeader(c) === "forecast2026")) {
      const map = indexMap(row);
      i += 1;
      while (i < rows.length && !rowEmpty(rows[i])) {
        const r = rows[i];
        scenarioRows.push({
          month: normalizeMonth(readAny(r, map, ["month"])),
          cases2024: num(readAny(r, map, ["cases2024"])),
          deaths2024: num(readAny(r, map, ["deaths2024"])),
          cases2025: num(readAny(r, map, ["cases2025"])),
          deaths2025: num(readAny(r, map, ["deaths2025"])),
          forecast2026: num(readAny(r, map, ["forecast2026"])),
          forecast2026Deaths: num(readAny(r, map, ["forecast2026deaths"])),
          riskLevel: clean(readAny(r, map, ["risklevel"])),
        });
        i += 1;
      }
      continue;
    }

    if (row0 === "district" && row.some((c) => normalizeHeader(c) === "forecast2026cases")) {
      const map = indexMap(row);
      i += 1;
      while (i < rows.length && !rowEmpty(rows[i])) {
        const r = rows[i];
        districtRows.push({
          district: clean(readAny(r, map, ["district"])),
          cases2025: num(readAny(r, map, ["cases2025"])),
          forecast2026Cases: num(readAny(r, map, ["forecast2026cases"])),
          likelyPeakMonth2026: clean(readAny(r, map, ["likelypeakmonth2026"])),
          riskLevel: clean(readAny(r, map, ["risklevel"])),
        });
        i += 1;
      }
      continue;
    }

    i += 1;
  }

  return { disease, scenarioGrowth, scenarioRows, districtRows };
}

export function parseLForecast(text) {
  const rows = parseRows(text).map((r) => r.map(clean));
  let disease = "";
  const stateRows = [];
  const districtMonthlyRows = [];
  const districtSummary = [];

  rows.forEach((r) => {
    if (normalizeHeader(r[0]).includes("diseaseselector")) disease = normalizeDisease(r[1]);
  });

  let i = 0;
  while (i < rows.length) {
    const row = rows[i];
    const row0 = normalizeHeader(row[0]);

    if (row0 === "month" && row.some((c) => normalizeHeader(c) === "forecastsamples2026")) {
      const map = indexMap(row);
      i += 1;
      while (i < rows.length && !rowEmpty(rows[i])) {
        const r = rows[i];
        const month = normalizeMonth(readAny(r, map, ["month"]));
        if (month) {
          stateRows.push({
            month,
            samples2024: num(readAny(r, map, ["samples2024"])),
            samples2025: num(readAny(r, map, ["samples2025"])),
            positive2024: num(readAny(r, map, ["positive2024"])),
            positive2025: num(readAny(r, map, ["positive2025"])),
            forecastSamples2026: num(readAny(r, map, ["forecastsamples2026"])),
            forecastTpr2026: num(readAny(r, map, ["forecasttpr2026"])),
            forecastPositive2026: num(readAny(r, map, ["forecastpositive2026"])),
            riskLevel: clean(readAny(r, map, ["risklevel2026", "risklevel"])),
          });
        }
        i += 1;
      }
      continue;
    }

    if (row0 === "district" && normalizeHeader(row[1]) === "month") {
      const idxDist = row.findIndex((c, idx) => idx <= 1 && normalizeHeader(c) === "district");
      const idxMonth = row.findIndex((c) => normalizeHeader(c) === "month");
      const idxForecastPos = row.findIndex((c) => normalizeHeader(c) === "forecastpositive2026");
      const idxForecastSam = row.findIndex((c) => normalizeHeader(c) === "forecastsamples2026");
      const idxScaledPos = row.findIndex((c) => normalizeHeader(c) === "scaledforecastpositives2026");
      const idxScaledSam = row.findIndex((c) => normalizeHeader(c) === "scaledforecastsamples2026");
      const idxSummaryDist = row.map((c, idx) => ({ idx, key: normalizeHeader(c) })).filter((x) => x.idx > 12 && x.key === "district")[0]?.idx ?? -1;
      const idxSummaryTotal = row.findIndex((c, idx) => idx > idxSummaryDist && normalizeHeader(c).includes("totalforecastpositive2026"));
      const idxSummaryPeak = row.findIndex((c, idx) => idx > idxSummaryDist && normalizeHeader(c).includes("peakmonth2026"));
      const idxSummaryRisk = row.findIndex((c, idx) => idx > idxSummaryDist && normalizeHeader(c).includes("districtrisklevel"));

      const sums = {};
      const sampleSums = {};
      const peaks = {};
      const risks = {};

      i += 1;
      while (i < rows.length && !rowEmpty(rows[i])) {
        const r = rows[i];
        const d = clean(r[idxDist]);
        const m = normalizeMonth(r[idxMonth]);
        if (d && m && normalizeHeader(d) !== "district") {
          const pos = idxScaledPos >= 0 && clean(r[idxScaledPos]) !== "" ? num(r[idxScaledPos]) : num(r[idxForecastPos]);
          const sam = idxScaledSam >= 0 && clean(r[idxScaledSam]) !== "" ? num(r[idxScaledSam]) : num(r[idxForecastSam]);
          districtMonthlyRows.push({ district: d, month: m, scaledForecastPositive2026: pos, scaledForecastSamples2026: sam });
          sums[d] = (sums[d] || 0) + pos;
          sampleSums[d] = (sampleSums[d] || 0) + sam;
        }

        const d2 = idxSummaryDist >= 0 ? clean(r[idxSummaryDist]) : "";
        if (d2 && normalizeHeader(d2) !== "district") {
          if (idxSummaryPeak >= 0 && clean(r[idxSummaryPeak])) peaks[d2] = clean(r[idxSummaryPeak]);
          if (idxSummaryRisk >= 0 && clean(r[idxSummaryRisk])) risks[d2] = clean(r[idxSummaryRisk]);
          if (idxSummaryTotal >= 0 && clean(r[idxSummaryTotal]) !== "") sums[d2] = num(r[idxSummaryTotal]);
        }
        i += 1;
      }

      Object.keys(sums).forEach((d) => {
        districtSummary.push({
          district: d,
          totalForecastPositive2026: Math.round(sums[d] || 0),
          totalForecastSamples2026: Math.round(sampleSums[d] || 0),
          peakMonth2026: peaks[d] || "",
          districtRiskLevel: risks[d] || "LOW",
        });
      });
      continue;
    }

    i += 1;
  }

  return { disease, stateRows, districtMonthlyRows, districtSummary };
}

export function parseTesting(text) {
  const rows = parseRows(text).map((r) => r.map(clean));
  let disease = "";
  let district = "";
  let year = 0;
  const techniqueRows = [];
  const monthlyRows = [];

  for (const r of rows) {
    if (normalizeHeader(r[0]) === "disease") continue;
    if (clean(r[0]) && clean(r[1]) && clean(r[2])) {
      disease = normalizeDisease(r[0]);
      district = clean(r[1]);
      year = num(r[2]);
      break;
    }
  }

  let i = 0;
  while (i < rows.length) {
    const row = rows[i];
    if (normalizeHeader(row[0]) === "testtechnique") {
      const map = indexMap(row);
      i += 1;
      while (i < rows.length && !rowEmpty(rows[i])) {
        const r = rows[i];
        const technique = clean(readAny(r, map, ["testtechnique"]));
        if (technique) {
          techniqueRows.push({
            technique,
            totalSamples: num(readAny(r, map, ["totalsamples"])),
            totalPositive: num(readAny(r, map, ["totalpositive"])),
            positivityPct: num(readAny(r, map, ["positivity"])),
          });
        }
        i += 1;
      }
      continue;
    }

    if (normalizeHeader(row[0]) === "month" && row.some((c) => normalizeHeader(c) === "overallpositivity")) {
      const map = indexMap(row);
      i += 1;
      while (i < rows.length && !rowEmpty(rows[i])) {
        const r = rows[i];
        const month = normalizeMonth(readAny(r, map, ["month"]));
        if (month) {
          monthlyRows.push({
            month,
            totalSamples: num(readAny(r, map, ["totalsamples"])),
            totalPositive: num(readAny(r, map, ["totalpositive"])),
            overallPositivity: num(readAny(r, map, ["overallpositivity"])),
            forecast2026Positive: num(readAny(r, map, ["forecast2026positive"])),
            riskLevel: clean(readAny(r, map, ["risklevel"])),
            techniquesUsedList: clean(readAny(r, map, ["techniquesusedlist"])),
          });
        }
        i += 1;
      }
      continue;
    }
    i += 1;
  }

  return { disease, district, year, techniqueRows, monthlyRows };
}

export function parseTechLong(text) {
  const rows = parseObjects(text);
  const groups = new Map();

  rows.forEach((r) => {
    const disease = normalizeDisease(r.Disease);
    const district = clean(r.District);
    const month = normalizeMonth(r.Month);
    const year = num(r.Year);
    const technique = clean(r.Test_Technique ?? r.TestTechnique);
    const samples = num(r.Samples);
    const positive = num(r.Positive);
    if (!disease || !district || !month || !year) return;

    const key = `${disease}|${district}|${year}`;
    if (!groups.has(key)) {
      groups.set(key, {
        disease,
        district,
        year,
        monthlyByMonth: new Map(),
        techniqueByName: new Map(),
      });
    }
    const g = groups.get(key);
    if (!g.monthlyByMonth.has(month)) {
      g.monthlyByMonth.set(month, { month, totalSamples: 0, totalPositive: 0, techniques: new Set() });
    }
    const m = g.monthlyByMonth.get(month);
    m.totalSamples += samples;
    m.totalPositive += positive;
    if (technique) m.techniques.add(technique);

    if (technique) {
      if (!g.techniqueByName.has(technique)) {
        g.techniqueByName.set(technique, { technique, totalSamples: 0, totalPositive: 0 });
      }
      const t = g.techniqueByName.get(technique);
      t.totalSamples += samples;
      t.totalPositive += positive;
    }
  });

  return [...groups.values()].map((g) => {
    const monthlyRows = [...g.monthlyByMonth.values()].map((m) => ({
      month: m.month,
      totalSamples: m.totalSamples,
      totalPositive: m.totalPositive,
      overallPositivity: m.totalSamples > 0 ? (m.totalPositive / m.totalSamples) * 100 : 0,
      forecast2026Positive: g.year === 2026 ? m.totalPositive : 0,
      riskLevel: "",
      techniquesUsedList: [...m.techniques].join(", "),
    }));
    const techniqueRows = [...g.techniqueByName.values()].map((t) => ({
      technique: t.technique,
      totalSamples: t.totalSamples,
      totalPositive: t.totalPositive,
      positivityPct: t.totalSamples > 0 ? (t.totalPositive / t.totalSamples) * 100 : 0,
    }));
    return {
      disease: g.disease,
      district: g.district,
      year: g.year,
      monthlyRows,
      techniqueRows,
    };
  });
}

export function detectAndParse(name, text) {
  const k = classifyCsv(name, text);
  if (k.isDiseaseMaster) return { type: "diseaseMaster", name, data: parseDiseaseMaster(text) };
  if (k.isPMaster) return { type: "pMaster", name, data: parsePMaster(text) };
  if (k.isLMaster) return { type: "lMaster", name, data: parseLMaster(text) };
  if (k.isPForecast) return { type: "pForecast", name, data: parsePForecast(text) };
  if (k.isLForecast) return { type: "lForecast", name, data: parseLForecast(text) };
  if (k.isTesting) return { type: "testing", name, data: parseTesting(text) };
  if (k.isTechLong) return { type: "testingLong", name, data: parseTechLong(text) };
  return null;
}
