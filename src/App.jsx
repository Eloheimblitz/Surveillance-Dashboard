import React, { useEffect, useMemo, useState } from "react";
import Chart from "./Chart.jsx";
import { MONTHS, MONTH_INDEX, clean, num, riskLabel, detectAndParse } from "./parsers.js";

const PAGE_SIZE = 20;

function fmt(v) {
  return new Intl.NumberFormat().format(num(v));
}

function mergeStore(prev, entries) {
  const next = {
    diseaseMaster: prev.diseaseMaster || [],
    pMaster: [...(prev.pMaster || [])],
    lMaster: [...(prev.lMaster || [])],
    pForecastByDisease: { ...(prev.pForecastByDisease || {}) },
    lForecastByDisease: { ...(prev.lForecastByDisease || {}) },
    testingByDisease: { ...(prev.testingByDisease || {}) },
    loadedFiles: [...(prev.loadedFiles || [])],
  };

  for (const entry of entries) {
    if (!entry) continue;
    next.loadedFiles.push(entry.name);
    if (entry.type === "diseaseMaster") next.diseaseMaster = entry.data || [];
    if (entry.type === "pMaster") next.pMaster = entry.data || [];
    if (entry.type === "lMaster") next.lMaster = entry.data || [];
    if (entry.type === "pForecast") {
      const d = clean(entry.data?.disease || entry.name);
      next.pForecastByDisease[d] = [...(next.pForecastByDisease[d] || []), { ...entry.data, fileName: entry.name }]
        .sort((a, b) => num(a.scenarioGrowth) - num(b.scenarioGrowth));
    }
    if (entry.type === "lForecast") {
      const d = clean(entry.data?.disease || entry.name);
      next.lForecastByDisease[d] = { ...entry.data, fileName: entry.name };
    }
    if (entry.type === "testing") {
      const d = clean(entry.data?.disease || entry.name);
      const record = {
        ...entry.data,
        fileName: entry.name,
        sourceKey: `${clean(entry.data?.district)}|${num(entry.data?.year)}`,
      };
      // Keep one record per district+year for each disease to avoid duplicate counting
      // when multiple copies of the same Testing_Technique_Dashboard file are uploaded.
      const existing = (next.testingByDisease[d] || []).filter((x) => x.sourceKey !== record.sourceKey);
      next.testingByDisease[d] = [...existing, record];
    }
    if (entry.type === "testingLong") {
      const rows = Array.isArray(entry.data) ? entry.data : [];
      rows.forEach((row, idx) => {
        const d = clean(row?.disease || entry.name);
        const record = {
          ...row,
          fileName: `${entry.name}#${idx + 1}`,
          sourceKey: `${clean(row?.district)}|${num(row?.year)}`,
        };
        const existing = (next.testingByDisease[d] || []).filter(
          (x) => !(x.fileName === record.fileName || x.sourceKey === record.sourceKey)
        );
        next.testingByDisease[d] = [...existing, record];
      });
    }
  }
  return next;
}

function rankRisk(a, b) {
  const order = { Low: 1, Moderate: 2, High: 3 };
  return (order[b] || 0) - (order[a] || 0);
}

export default function App() {
  const [store, setStore] = useState({
    diseaseMaster: [], pMaster: [], lMaster: [], pForecastByDisease: {}, lForecastByDisease: {}, testingByDisease: {}, loadedFiles: [],
  });
  const [form, setForm] = useState("P-Form");
  const [disease, setDisease] = useState("");
  const [year, setYear] = useState("2026");
  const [district, setDistrict] = useState("All");
  const [scenarioIndex, setScenarioIndex] = useState(0);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const [districtGeoJson, setDistrictGeoJson] = useState(null);
  const [trendDistrict, setTrendDistrict] = useState("All");
  const [sectionPage, setSectionPage] = useState("Overview");
  const [analysisVisual, setAnalysisVisual] = useState("Monthly Trend");

  useEffect(() => {
    let cancelled = false;
    async function loadDefaultGeo() {
      try {
        const res = await fetch("/meghalaya_districts.json");
        if (!res.ok) return;
        const json = await res.json();
        if (!cancelled && json?.type === "FeatureCollection") setDistrictGeoJson(json);
      } catch {
        // optional file
      }
    }
    loadDefaultGeo();
    return () => { cancelled = true; };
  }, []);

  const diseaseOptions = useMemo(() => {
    const all = Array.from(new Set([
      ...Object.keys(store.pForecastByDisease),
      ...Object.keys(store.lForecastByDisease),
      ...Object.keys(store.testingByDisease),
    ])).filter(Boolean).sort();
    if (form === "P-Form") return all.filter((d) => (store.pForecastByDisease[d] || []).length);
    if (form === "L-Form") return all.filter((d) => store.lForecastByDisease[d]);
    return all.filter((d) => (store.testingByDisease[d] || []).length);
  }, [store, form]);

  useEffect(() => {
    if (!diseaseOptions.length) { setDisease(""); return; }
    if (!diseaseOptions.includes(disease)) setDisease(diseaseOptions[0]);
  }, [diseaseOptions, disease]);

  const pVariants = store.pForecastByDisease[disease] || [];
  const p = pVariants[scenarioIndex] || pVariants[0] || null;
  const l = store.lForecastByDisease[disease] || null;
  const tt = store.testingByDisease[disease] || [];

  useEffect(() => {
    if (scenarioIndex >= pVariants.length) setScenarioIndex(0);
  }, [scenarioIndex, pVariants.length]);

  const monthlyRows = useMemo(() => {
    if (form === "P-Form") {
      return (p?.scenarioRows || []).slice().sort((a, b) => (MONTH_INDEX[a.month] || 99) - (MONTH_INDEX[b.month] || 99)).map((r) => ({
        month: r.month,
        y2024: num(r.cases2024), y2025: num(r.cases2025), y2026: num(r.forecast2026),
        aux2024: num(r.deaths2024), aux2025: num(r.deaths2025), aux2026: num(r.forecast2026Deaths),
        risk: riskLabel(r.riskLevel),
      }));
    }
    if (form === "L-Form") {
      return (l?.stateRows || []).slice().sort((a, b) => (MONTH_INDEX[a.month] || 99) - (MONTH_INDEX[b.month] || 99)).map((r) => ({
        month: r.month,
        y2024: num(r.positive2024), y2025: num(r.positive2025), y2026: num(r.forecastPositive2026),
        aux2024: num(r.samples2024) > 0 ? (num(r.positive2024) / num(r.samples2024)) * 100 : 0,
        aux2025: num(r.samples2025) > 0 ? (num(r.positive2025) / num(r.samples2025)) * 100 : 0,
        aux2026: num(r.forecastTpr2026),
        risk: riskLabel(r.riskLevel),
      }));
    }
    const map = new Map();
    const ttYears = Array.from(new Set((tt || []).map((file) => num(file.year)).filter((y) => y > 0))).sort((a, b) => a - b);
    const latestBaselineYear = ttYears.length ? ttYears[ttYears.length - 1] : 0;
    const selectedYear = num(year);
    const forecastBaselineYear = year === "All" || selectedYear === 2026 ? latestBaselineYear : selectedYear;
    (tt || []).forEach((file) => {
      (file.monthlyRows || []).forEach((r) => {
        if (!map.has(r.month)) {
          map.set(r.month, {
            month: r.month,
            y2024: 0,
            y2025: 0,
            y2026: 0,
            aux2024: 0,
            aux2025: 0,
            aux2026: 0,
            s2024: 0,
            s2025: 0,
            s2026: 0,
            risk: "Low",
          });
        }
        const row = map.get(r.month);
        if (num(file.year) === 2024) {
          row.y2024 += num(r.totalPositive);
          row.s2024 += num(r.totalSamples);
        }
        if (num(file.year) === 2025) {
          row.y2025 += num(r.totalPositive);
          row.s2025 += num(r.totalSamples);
        }
        if (num(file.year) === forecastBaselineYear) {
          row.y2026 += num(r.forecast2026Positive);
          row.s2026 += num(r.totalSamples);
        }
        const rr = riskLabel(r.riskLevel);
        if (rankRisk(row.risk, rr) > 0) row.risk = rr;
      });
    });
    map.forEach((row) => {
      row.aux2024 = row.s2024 > 0 ? (row.y2024 / row.s2024) * 100 : 0;
      row.aux2025 = row.s2025 > 0 ? (row.y2025 / row.s2025) * 100 : 0;
      row.aux2026 = row.s2026 > 0 ? (row.y2026 / row.s2026) * 100 : 0;
    });
    return [...map.values()].sort((a, b) => (MONTH_INDEX[a.month] || 99) - (MONTH_INDEX[b.month] || 99));
  }, [form, p, l, tt, year]);

  const districtRows = useMemo(() => {
    if (form === "P-Form") {
      return (p?.districtRows || []).map((r) => ({
        district: r.district, current: num(r.cases2025), forecast: num(r.forecast2026Cases), aux: 0,
        peakMonth: r.likelyPeakMonth2026 || "", risk: riskLabel(r.riskLevel),
      }));
    }
    if (form === "L-Form") {
      const summaryByDistrict = new Map((l?.districtSummary || []).map((r) => [r.district, r]));
      const agg = new Map();
      (l?.districtMonthlyRows || []).forEach((r) => {
        const d = r.district || "Unknown";
        if (!agg.has(d)) agg.set(d, { district: d, forecast: 0, aux: 0, peakMonth: "", peakVal: -1 });
        const item = agg.get(d);
        const pos = num(r.scaledForecastPositive2026);
        item.forecast += pos;
        item.aux += num(r.scaledForecastSamples2026);
        if (pos > item.peakVal) {
          item.peakVal = pos;
          item.peakMonth = r.month || "";
        }
      });
      return [...agg.values()].map((r) => {
        const s = summaryByDistrict.get(r.district);
        return {
          district: r.district,
          current: num(r.forecast),
          forecast: num(r.forecast),
          aux: num(r.aux),
          peakMonth: r.peakMonth || s?.peakMonth2026 || "",
          risk: riskLabel(s?.districtRiskLevel || "LOW"),
        };
      });
    }
    const out = new Map();
    const yearFilter = year === "All" ? null : num(year);
    const ttYears = Array.from(new Set((tt || []).map((file) => num(file.year)).filter((y) => y > 0))).sort((a, b) => a - b);
    const latestBaselineYear = ttYears.length ? ttYears[ttYears.length - 1] : 0;
    const forecastBaselineYear = yearFilter === null || yearFilter === 2026 ? latestBaselineYear : yearFilter;
    (tt || [])
      .filter((file) => (yearFilter === null || yearFilter === 2026 ? true : num(file.year) === yearFilter))
      .forEach((file) => {
      const d = file.district || "Unknown";
      if (!out.has(d)) out.set(d, { district: d, current: 0, forecast: 0, aux: 0, peakMonth: "", risk: "Low" });
      let peak = -1;
      (file.monthlyRows || []).forEach((r) => {
        const rec = out.get(d);
        rec.current += num(r.totalPositive);
        if (num(file.year) === forecastBaselineYear) rec.forecast += num(r.forecast2026Positive);
        rec.aux += num(r.totalSamples);
        const rr = riskLabel(r.riskLevel);
        if (rankRisk(rec.risk, rr) > 0) rec.risk = rr;
        if (num(r.totalPositive) > peak) { peak = num(r.totalPositive); rec.peakMonth = r.month; }
      });
      });
    return [...out.values()];
  }, [form, p, l, tt, year]);

  const districtOptions = useMemo(() => ["All", ...Array.from(new Set(districtRows.map((r) => r.district))).sort()], [districtRows]);
  useEffect(() => { if (!districtOptions.includes(district)) setDistrict("All"); }, [districtOptions, district]);

  const detailedRows = useMemo(() => {
    const rows = [];
    if (form === "P-Form") {
      (p?.scenarioRows || []).forEach((r) => {
        rows.push({ year: 2024, month: r.month, district: "State Total", cases: num(r.cases2024), deaths: num(r.deaths2024), forecast: num(r.cases2024), risk: riskLabel(r.riskLevel), source: "P_FORECAST" });
        rows.push({ year: 2025, month: r.month, district: "State Total", cases: num(r.cases2025), deaths: num(r.deaths2025), forecast: num(r.cases2025), risk: riskLabel(r.riskLevel), source: "P_FORECAST" });
        rows.push({ year: 2026, month: r.month, district: "State Total", cases: num(r.forecast2026), deaths: num(r.forecast2026Deaths), forecast: num(r.forecast2026), risk: riskLabel(r.riskLevel), source: "P_FORECAST" });
      });
      store.pMaster.filter((r) => r.disease === disease).forEach((r) => rows.push({ year: r.year, month: r.month, district: r.district, cases: num(r.cases), deaths: num(r.deaths), forecast: num(r.cases), risk: "Low", source: "P_MasterData" }));
    } else if (form === "L-Form") {
      (l?.stateRows || []).forEach((r) => {
        rows.push({ year: 2024, month: r.month, district: "State Total", cases: num(r.positive2024), deaths: 0, forecast: num(r.positive2024), risk: riskLabel(r.riskLevel), source: "L_FORECAST" });
        rows.push({ year: 2025, month: r.month, district: "State Total", cases: num(r.positive2025), deaths: 0, forecast: num(r.positive2025), risk: riskLabel(r.riskLevel), source: "L_FORECAST" });
        rows.push({ year: 2026, month: r.month, district: "State Total", cases: num(r.forecastPositive2026), deaths: 0, forecast: num(r.forecastPositive2026), risk: riskLabel(r.riskLevel), source: "L_FORECAST" });
      });
      store.lMaster.filter((r) => r.disease === disease).forEach((r) => rows.push({ year: r.year, month: r.month, district: r.district, cases: num(r.totalPositive), deaths: 0, forecast: num(r.totalPositive), risk: "Low", source: "L_MasterData" }));
      (l?.districtMonthlyRows || []).forEach((r) => rows.push({ year: 2026, month: r.month, district: r.district, cases: num(r.scaledForecastPositive2026), deaths: 0, forecast: num(r.scaledForecastPositive2026), risk: "Moderate", source: "L_FORECAST_DISTRICT" }));
    } else {
      (tt || []).forEach((file) => {
        (file.monthlyRows || []).forEach((r) => rows.push({ year: num(file.year), month: r.month, district: file.district || "Unknown", cases: num(r.totalPositive), deaths: 0, forecast: num(r.forecast2026Positive), risk: riskLabel(r.riskLevel), source: file.fileName, technique: r.techniquesUsedList || "" }));
      });
    }
    return rows;
  }, [form, p, l, tt, store.pMaster, store.lMaster, disease]);

  const districtTrendSourceRows = useMemo(() => {
    if (form === "P-Form") {
      const base = store.pMaster
        .filter((r) => r.disease === disease)
        .filter((r) => num(r.year) === 2024 || num(r.year) === 2025)
        .map((r) => ({ district: r.district, month: r.month, value: num(r.cases), year: num(r.year) }));

      const rows2025 = base.filter((r) => r.year === 2025);
      const byDistrictMonth2025 = new Map();
      const districtTotals2025 = new Map();
      rows2025.forEach((r) => {
        const key = `${r.district}|${r.month}`;
        byDistrictMonth2025.set(key, (byDistrictMonth2025.get(key) || 0) + num(r.value));
        districtTotals2025.set(r.district, (districtTotals2025.get(r.district) || 0) + num(r.value));
      });

      const scenarioTotal = (p?.scenarioRows || []).reduce((s, r) => s + num(r.forecast2026), 0);
      const scenarioRatios = new Map(
        (p?.scenarioRows || []).map((r) => [r.month, scenarioTotal > 0 ? num(r.forecast2026) / scenarioTotal : 1 / 12])
      );

      const forecastRows2026 = (p?.districtRows || []).flatMap((d) => {
        const forecastTotal = num(d.forecast2026Cases);
        const total2025 = districtTotals2025.get(d.district) || 0;
        return MONTHS.map((m) => {
          const y2025Month = byDistrictMonth2025.get(`${d.district}|${m}`) || 0;
          const ratio = total2025 > 0 ? (y2025Month / total2025) : (scenarioRatios.get(m) || 0);
          return { district: d.district, month: m, value: Math.round(forecastTotal * ratio), year: 2026 };
        });
      });

      return [...base, ...forecastRows2026];
    }

    if (form === "L-Form") {
      const histRows = store.lMaster
        .filter((r) => r.disease === disease)
        .filter((r) => num(r.year) === 2024 || num(r.year) === 2025)
        .map((r) => ({ district: r.district, month: r.month, value: num(r.totalPositive), year: num(r.year) }));
      const forecastRows = (l?.districtMonthlyRows || []).map((r) => ({
        district: r.district,
        month: r.month,
        value: num(r.scaledForecastPositive2026),
        year: 2026,
      }));
      return [...histRows, ...forecastRows];
    }

    const histRows = (tt || [])
      .filter((file) => num(file.year) === 2024 || num(file.year) === 2025)
      .flatMap((file) =>
        (file.monthlyRows || []).map((r) => ({
          district: file.district || "Unknown",
          month: r.month,
          value: num(r.totalPositive),
          year: num(file.year),
        }))
      );
    const forecastRows = (tt || []).flatMap((file) =>
      (file.monthlyRows || []).map((r) => ({
        district: file.district || "Unknown",
        month: r.month,
        value: num(r.forecast2026Positive),
        year: 2026,
      }))
    );
    return [...histRows, ...forecastRows];
  }, [form, store.pMaster, store.lMaster, tt, disease, p, l]);

  const trendDistrictOptions = useMemo(() => {
    const all = Array.from(new Set(
      districtTrendSourceRows
        .map((r) => r.district || "Unknown")
        .filter((d) => d && d !== "State Total")
    )).sort();
    return all;
  }, [districtTrendSourceRows]);

  useEffect(() => {
    if (!trendDistrictOptions.length) {
      setTrendDistrict("All");
      return;
    }
    if (trendDistrict !== "All" && !trendDistrictOptions.includes(trendDistrict)) {
      setTrendDistrict(trendDistrictOptions[0]);
      return;
    }
    if (trendDistrict === "All") {
      setTrendDistrict(trendDistrictOptions[0]);
    }
  }, [trendDistrictOptions, trendDistrict]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return detailedRows
      .filter((r) => (year === "All" ? true : String(r.year) === year))
      .filter((r) => (district === "All" ? true : r.district === district))
      .filter((r) => !q || `${r.month} ${r.district} ${r.risk} ${r.source}`.toLowerCase().includes(q));
  }, [detailedRows, year, district, search]);

  const summary = useMemo(() => {
    if (form === "Testing Technique") {
      const selectedYear = num(year);
      const yearFilter = year === "All" ? null : selectedYear;
      const districtFilter = district === "All" ? null : district;
      const ttYears = Array.from(new Set((tt || []).map((file) => num(file.year)).filter((y) => y > 0))).sort((a, b) => a - b);
      const latestBaselineYear = ttYears.length ? ttYears[ttYears.length - 1] : 0;
      const forecastBaselineYear = year === "All" || selectedYear === 2026 ? latestBaselineYear : selectedYear;

      let total = 0;
      let totalSamples = 0;
      let forecast = 0;
      const districtRisk = new Map();

      (tt || [])
        .filter((file) => (districtFilter ? (file.district || "Unknown") === districtFilter : true))
        .filter((file) => {
          if (yearFilter === null) return true;
          if (yearFilter === 2026) return num(file.year) === forecastBaselineYear;
          return num(file.year) === yearFilter;
        })
        .forEach((file) => {
          const d = file.district || "Unknown";
          (file.monthlyRows || []).forEach((r) => {
            const pos = num(r.totalPositive);
            const sam = num(r.totalSamples);
            const fc = num(r.forecast2026Positive);
            total += yearFilter === 2026 ? fc : pos;
            totalSamples += sam;
            if (num(file.year) === forecastBaselineYear) forecast += fc;
            const rr = riskLabel(r.riskLevel);
            const prev = districtRisk.get(d) || "Low";
            if (rankRisk(prev, rr) > 0) districtRisk.set(d, rr);
            else if (!districtRisk.has(d)) districtRisk.set(d, prev);
          });
        });

      return {
        total,
        deaths: 0,
        forecast,
        districts: districtRows.length,
        highRisk: [...districtRisk.values()].filter((r) => r === "High").length,
        positivity: totalSamples > 0 ? (total / totalSamples) * 100 : 0,
      };
    }

    const stateRows = filteredRows.filter((r) => r.district === "State Total");
    const hasStateRows = stateRows.length > 0;
    const scopedRows = district === "All" && hasStateRows ? stateRows : filteredRows;

    return {
      total: scopedRows.reduce((s, r) => s + num(r.cases), 0),
      deaths: scopedRows.reduce((s, r) => s + num(r.deaths), 0),
      forecast: scopedRows.filter((r) => num(r.year) === 2026).reduce((s, r) => s + num(r.forecast), 0),
      districts: districtRows.length,
      highRisk: districtRows.filter((r) => r.risk === "High").length,
      positivity: 0,
    };
  }, [form, filteredRows, districtRows, district, tt, year]);


  const top5Config = useMemo(() => {
    const districtFilter = district === "All" ? null : district;

    if (year === "2026") {
      const rows = [...districtRows]
        .filter((r) => (districtFilter ? r.district === districtFilter : true))
        .sort((a, b) => num(b.forecast) - num(a.forecast))
        .slice(0, 5)
        .map((r) => ({ district: r.district, peakMonth: r.peakMonth, value: num(r.forecast) }));
      return { subtitle: "By 2026 forecast", rows };
    }

    const scoped = detailedRows
      .filter((r) => r.district && r.district !== "State Total")
      .filter((r) => (year === "All" ? true : String(r.year) === year))
      .filter((r) => (districtFilter ? r.district === districtFilter : true));

    const agg = new Map();
    scoped.forEach((r) => {
      const d = r.district;
      if (!agg.has(d)) agg.set(d, { district: d, value: 0, peakMonth: "", peakVal: -1 });
      const item = agg.get(d);
      const v = num(r.cases);
      item.value += v;
      if (v > item.peakVal) {
        item.peakVal = v;
        item.peakMonth = r.month || "";
      }
    });

    const rows = [...agg.values()]
      .sort((a, b) => num(b.value) - num(a.value))
      .slice(0, 5)
      .map((r) => ({ district: r.district, peakMonth: r.peakMonth, value: num(r.value) }));

    const subtitle = year === "All" ? "By total cases/positives" : `By ${year} cases/positives`;
    return { subtitle, rows };
  }, [year, district, districtRows, detailedRows]);

  const districtNameKey = (v) => clean(v).toLowerCase().replace(/[^a-z]/g, "");

  const mapRows = useMemo(() => {
    const base = detailedRows
      .filter((r) => r.district && r.district !== "State Total")
      .filter((r) => (year === "All" ? true : String(r.year) === year));
    const agg = new Map();
    base.forEach((r) => {
      const d = r.district;
      if (!agg.has(d)) agg.set(d, { district: d, value: 0, deaths: 0, forecast: 0, risk: "Low" });
      const item = agg.get(d);
      item.value += num(r.cases);
      item.deaths += num(r.deaths);
      item.forecast += num(r.forecast);
      const rr = r.risk || "Low";
      if (rankRisk(item.risk, rr) > 0) item.risk = rr;
    });
    if (!agg.size) {
      districtRows.forEach((r) => {
        const displayValue = form === "P-Form" && year === "2026" ? num(r.forecast) : num(r.current);
        agg.set(r.district, {
          district: r.district,
          value: displayValue,
          deaths: 0,
          forecast: num(r.forecast),
          risk: r.risk || "Low",
        });
      });
    }
    return [...agg.values()];
  }, [detailedRows, year, districtRows, form]);

  const lineOption = useMemo(() => ({
    tooltip: { trigger: "axis" },
    legend: { top: 0, data: ["2024", "2025", "2026 Forecast"], textStyle: { color: "#dcecff" } },
    grid: { left: 50, right: 20, top: 40, bottom: 30 },
    xAxis: {
      type: "category",
      data: monthlyRows.map((r) => r.month),
      axisLabel: { color: "#cfe3fa" },
      axisLine: { lineStyle: { color: "#8fb0d1" } },
    },
    yAxis: {
      type: "value",
      name: form === "P-Form" ? "Cases" : "Positives",
      nameTextStyle: { color: "#dcecff" },
      axisLabel: { color: "#cfe3fa" },
      splitLine: { lineStyle: { color: "rgba(180,210,245,0.25)" } },
    },
    series: [
      { name: "2024", type: "line", smooth: true, data: monthlyRows.map((r) => r.y2024) },
      { name: "2025", type: "line", smooth: true, data: monthlyRows.map((r) => r.y2025) },
      { name: "2026 Forecast", type: "line", smooth: true, data: monthlyRows.map((r) => r.y2026) },
    ],
  }), [monthlyRows, form]);

  const auxOption = useMemo(() => ({
    tooltip: { trigger: "axis" },
    legend: {
      top: 4,
      data: form === "P-Form"
        ? ["2024 Deaths", "2025 Deaths", "2026 Forecast Deaths"]
        : ["2024 Rate", "2025 Rate", "2026 Forecast Rate"],
      textStyle: { color: "#dcecff" },
    },
    grid: { left: 58, right: 20, top: 70, bottom: 34 },
    xAxis: {
      type: "category",
      data: monthlyRows.map((r) => r.month),
      axisLabel: { color: "#cfe3fa" },
      axisLine: { lineStyle: { color: "#8fb0d1" } },
    },
    yAxis: {
      type: "value",
      name: form === "P-Form" ? "Deaths" : "TPR %",
      nameGap: 18,
      nameTextStyle: { color: "#dcecff" },
      axisLabel: { color: "#cfe3fa", formatter: form === "P-Form" ? "{value}" : "{value}%" },
      splitLine: { lineStyle: { color: "rgba(180,210,245,0.25)" } },
    },
    series: form === "P-Form" ? [
      { name: "2024 Deaths", type: "bar", data: monthlyRows.map((r) => r.aux2024) },
      { name: "2025 Deaths", type: "bar", data: monthlyRows.map((r) => r.aux2025) },
      { name: "2026 Forecast Deaths", type: "bar", data: monthlyRows.map((r) => r.aux2026) },
    ] : [
      { name: "2024 Rate", type: "line", smooth: true, data: monthlyRows.map((r) => r.aux2024) },
      { name: "2025 Rate", type: "line", smooth: true, data: monthlyRows.map((r) => r.aux2025) },
      { name: "2026 Forecast Rate", type: "line", smooth: true, data: monthlyRows.map((r) => r.aux2026) },
    ],
  }), [monthlyRows, form]);

  const techniqueStackOption = useMemo(() => {
    const yearFilter = year === "All" ? null : num(year);
    const districtFilter = district === "All" ? null : district;
    const rows = (tt || [])
      .filter((file) => (yearFilter === null ? true : num(file.year) === yearFilter))
      .filter((file) => (districtFilter === null ? true : (file.district || "Unknown") === districtFilter));

    const byDistrict = new Map();
    const techniqueSet = new Set();
    const dedupe = new Map();

    rows.forEach((file) => {
      const d = file.district || "Unknown";
      (file.techniqueRows || []).forEach((t) => {
        const tech = clean(t.technique) || "Unknown Technique";
        const key = `${clean(d).toLowerCase()}|${num(file.year)}|${clean(tech).toLowerCase()}`;
        dedupe.set(key, {
          district: d,
          technique: tech,
          totalPositive: num(t.totalPositive),
          totalSamples: num(t.totalSamples),
        });
      });
    });

    dedupe.forEach((item) => {
      if (!byDistrict.has(item.district)) byDistrict.set(item.district, new Map());
      const techMap = byDistrict.get(item.district);
      techniqueSet.add(item.technique);
      if (!techMap.has(item.technique)) techMap.set(item.technique, { positive: 0, samples: 0 });
      const cur = techMap.get(item.technique);
      cur.positive += item.totalPositive;
      cur.samples += item.totalSamples;
      techMap.set(item.technique, cur);
    });

    const districtPositiveTotalsMap = new Map();
    byDistrict.forEach((techMap, districtName) => {
      let totalPos = 0;
      techMap.forEach((v) => { totalPos += num(v.positive); });
      districtPositiveTotalsMap.set(districtName, totalPos);
    });

    const districts = [...byDistrict.keys()].sort((a, b) => num(districtPositiveTotalsMap.get(b)) - num(districtPositiveTotalsMap.get(a)));
    const techniques = [...techniqueSet].sort();
    const districtSampleTotalsMap = new Map();
    byDistrict.forEach((techMap, districtName) => {
      let totalSam = 0;
      techMap.forEach((v) => { totalSam += num(v.samples); });
      districtSampleTotalsMap.set(districtName, totalSam);
    });
    const pct = (v, t) => (t > 0 ? (num(v) / num(t)) * 100 : 0);
    return {
      color: ["#5470c6", "#91cc75", "#fac858", "#ee6666", "#73c0de", "#3ba272", "#fc8452", "#9a60b4", "#ea7ccc"],
      title: [
        { text: "Technique Share in Positives (%)", left: "19%", top: 40, textStyle: { color: "#dcecff", fontSize: 12, fontWeight: 600 } },
        { text: "Technique Share in Samples (%)", left: "66%", top: 40, textStyle: { color: "#dcecff", fontSize: 12, fontWeight: 600 } },
      ],
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        formatter: (params) => {
          const list = Array.isArray(params) ? params : [params];
          const districtName = list[0]?.axisValue || "";
          const lines = [districtName];
          const totalPos = num(districtPositiveTotalsMap.get(districtName));
          const totalSam = num(districtSampleTotalsMap.get(districtName));
          lines.push(`Total Positives: ${new Intl.NumberFormat().format(totalPos)}`);
          lines.push(`Total Samples: ${new Intl.NumberFormat().format(totalSam)}`);
          lines.push("---");
          techniques.forEach((tech) => {
            const pos = num(byDistrict.get(districtName)?.get(tech)?.positive || 0);
            const sam = num(byDistrict.get(districtName)?.get(tech)?.samples || 0);
            lines.push(`${tech}: ${new Intl.NumberFormat().format(pos)} (${pct(pos, totalPos).toFixed(1)}%) positives | ${new Intl.NumberFormat().format(sam)} (${pct(sam, totalSam).toFixed(1)}%) samples`);
          });
          return lines.join("<br/>");
        },
      },
      legend: { top: 4, type: "scroll", textStyle: { color: "#dcecff" } },
      grid: [
        { left: 170, right: "55%", top: 70, bottom: 40 },
        { left: "56%", right: 40, top: 70, bottom: 40 },
      ],
      xAxis: [
        {
          type: "value",
          min: 0,
          max: 100,
          axisLabel: { color: "#cfe3fa", formatter: "{value}%" },
          axisLine: { lineStyle: { color: "#8fb0d1" } },
          splitLine: { lineStyle: { color: "rgba(180,210,245,0.2)" } },
        },
        {
          type: "value",
          gridIndex: 1,
          min: 0,
          max: 100,
          axisLabel: { color: "#cfe3fa", formatter: "{value}%" },
          axisLine: { lineStyle: { color: "#8fb0d1" } },
          splitLine: { lineStyle: { color: "rgba(180,210,245,0.2)" } },
        },
      ],
      yAxis: [
        {
          type: "category",
          data: districts,
          inverse: true,
          axisLabel: { color: "#cfe3fa", width: 150, overflow: "truncate", ellipsis: "..." },
          axisLine: { lineStyle: { color: "#8fb0d1" } },
        },
        {
          type: "category",
          gridIndex: 1,
          data: districts,
          inverse: true,
          axisLabel: { show: false, color: "#cfe3fa" },
          axisLine: { lineStyle: { color: "#8fb0d1" } },
        },
      ],
      series: [
        ...techniques.map((tech) => ({
          name: tech,
          type: "bar",
          stack: "positiveStackPct",
          xAxisIndex: 0,
          yAxisIndex: 0,
          emphasis: { focus: "series" },
          barMinHeight: 2,
          data: districts.map((d) => {
            const pos = num(byDistrict.get(d)?.get(tech)?.positive || 0);
            const tot = num(districtPositiveTotalsMap.get(d));
            return pct(pos, tot);
          }),
        })),
        ...techniques.map((tech) => ({
          name: tech,
          type: "bar",
          stack: "sampleStackPct",
          xAxisIndex: 1,
          yAxisIndex: 1,
          emphasis: { focus: "series" },
          barMinHeight: 2,
          data: districts.map((d) => {
            const sam = num(byDistrict.get(d)?.get(tech)?.samples || 0);
            const tot = num(districtSampleTotalsMap.get(d));
            return pct(sam, tot);
          }),
        })),
      ],
    };
  }, [tt, year, district]);

  const districtChartOption = useMemo(() => {
    const rows = [...districtRows].sort((a, b) => b.forecast - a.forecast).slice(0, 12);
    return {
      tooltip: { trigger: "axis" },
      grid: { left: 52, right: 16, top: 12, bottom: 80 },
      xAxis: { type: "category", data: rows.map((r) => r.district), axisLabel: { rotate: 28, color: "#cfe3fa" }, axisLine: { lineStyle: { color: "#8fb0d1" } } },
      yAxis: { type: "value", axisLabel: { color: "#cfe3fa" }, splitLine: { lineStyle: { color: "rgba(180,210,245,0.25)" } } },
      series: [{ type: "bar", data: rows.map((r) => r.forecast), itemStyle: { color: "#18886f" } }],
    };
  }, [districtRows]);

  const districtTrendOption = useMemo(() => {
    const selected = trendDistrict !== "All" ? trendDistrict : (trendDistrictOptions[0] || "");
    const monthMap2024 = new Map();
    const monthMap2025 = new Map();
    const monthMap2026 = new Map();
    districtTrendSourceRows
      .filter((r) => (r.district || "Unknown") === selected)
      .forEach((r) => {
        const m = r.month;
        if (!m) return;
        if (num(r.year) === 2024) monthMap2024.set(m, (monthMap2024.get(m) || 0) + num(r.value));
        if (num(r.year) === 2025) monthMap2025.set(m, (monthMap2025.get(m) || 0) + num(r.value));
        if (num(r.year) === 2026) monthMap2026.set(m, (monthMap2026.get(m) || 0) + num(r.value));
      });

    const series = selected ? [
      {
        name: "2024",
        type: "line",
        smooth: true,
        showSymbol: true,
        symbolSize: 5,
        data: MONTHS.map((m) => monthMap2024.get(m) || 0),
      },
      {
        name: "2025",
        type: "line",
        smooth: true,
        showSymbol: true,
        symbolSize: 5,
        data: MONTHS.map((m) => monthMap2025.get(m) || 0),
      },
      {
        name: "2026 Forecast",
        type: "line",
        smooth: true,
        showSymbol: true,
        symbolSize: 5,
        data: MONTHS.map((m) => monthMap2026.get(m) || 0),
      },
    ] : [];

    return {
      tooltip: { trigger: "axis" },
      legend: { top: 4, data: selected ? ["2024", "2025", "2026 Forecast"] : [], textStyle: { color: "#dcecff" } },
      grid: { left: 58, right: 20, top: 66, bottom: 36 },
      xAxis: { type: "category", data: MONTHS, axisLabel: { color: "#cfe3fa" }, axisLine: { lineStyle: { color: "#8fb0d1" } } },
      yAxis: {
        type: "value",
        name: form === "P-Form" ? "Cases" : "Positives",
        nameTextStyle: { color: "#dcecff" },
        axisLabel: { color: "#cfe3fa" },
        splitLine: { lineStyle: { color: "rgba(180,210,245,0.25)" } },
      },
      series,
    };
  }, [form, districtTrendSourceRows, trendDistrict, trendDistrictOptions]);

  const heatmapOption = useMemo(() => {
    let rows = filteredRows.filter((r) => r.district !== "State Total");
    if (!rows.length) {
      rows = detailedRows.filter((r) => r.district !== "State Total");
    }
    const dists = Array.from(new Set(rows.map((r) => r.district))).sort();
    const data = [];
    dists.forEach((d, yi) => MONTHS.forEach((m, xi) => data.push([xi, yi, rows.filter((r) => r.district === d && r.month === m).reduce((s, r) => s + num(r.cases), 0)])));
    const maxVal = Math.max(1, ...data.map((x) => x[2] || 0));
    return {
      tooltip: { formatter: (p) => `${dists[p.value[1]]}<br/>${MONTHS[p.value[0]]}: ${fmt(p.value[2])}` },
      grid: { left: 130, right: 24, top: 14, bottom: 70 },
      xAxis: { type: "category", data: MONTHS, splitArea: { show: true }, axisLabel: { color: "#cfe3fa" }, axisLine: { lineStyle: { color: "#8fb0d1" } } },
      yAxis: { type: "category", data: dists, axisLabel: { interval: 0, width: 120, overflow: "truncate", color: "#dcecff" }, splitArea: { show: true } },
      visualMap: { min: 0, max: maxVal, orient: "horizontal", left: "center", bottom: 12, calculable: true, textStyle: { color: "#dcecff" } },
      series: [{ type: "heatmap", data, label: { show: false }, emphasis: { itemStyle: { borderColor: "#fff", borderWidth: 1 } } }],
    };
  }, [filteredRows, detailedRows]);

  const districtMapOption = useMemo(() => {
    if (!districtGeoJson?.features?.length) return null;
    const valueByKey = new Map(mapRows.map((r) => [districtNameKey(r.district), r]));
    const featureNames = districtGeoJson.features.map((f) => clean(f?.properties?.shapeName || f?.properties?.name || ""));
    const data = featureNames.map((name) => {
      const rec = valueByKey.get(districtNameKey(name));
      return {
        name,
        value: rec ? num(rec.value) : 0,
        forecast: rec ? num(rec.forecast) : 0,
        deaths: rec ? num(rec.deaths) : 0,
        risk: rec?.risk || "Low",
        selected: district !== "All" && districtNameKey(district) === districtNameKey(name),
      };
    });
    const maxVal = Math.max(1, ...data.map((d) => num(d.value)));

    return {
      tooltip: {
        trigger: "item",
        formatter: (p) => {
          const v = p.data || {};
          return `${p.name}<br/>Cases/Positives: ${fmt(v.value)}<br/>Forecast: ${fmt(v.forecast)}<br/>Deaths: ${fmt(v.deaths)}<br/>Risk: ${v.risk || "Low"}`;
        },
      },
      visualMap: {
        min: 0,
        max: maxVal,
        left: 10,
        bottom: 12,
        text: ["High", "Low"],
        calculable: true,
        textStyle: { color: "#eaf4ff" },
        inRange: { color: ["#1ea65a", "#f3cf4d", "#d94141"] },
      },
      series: [{
        type: "map",
        map: "meghalaya_districts",
        nameProperty: "shapeName",
        roam: true,
        selectedMode: "single",
        label: { show: true, fontSize: 9, color: "#f6fbff" },
        emphasis: { label: { show: true, fontWeight: "bold", color: "#ffffff" }, itemStyle: { areaColor: "#ff8f6a" } },
        itemStyle: { borderColor: "#d6e7f8", borderWidth: 0.9 },
        data,
      }],
    };
  }, [districtGeoJson, mapRows, district]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  useEffect(() => setPage(1), [search, year, district, disease, form]);
  useEffect(() => { if (page > totalPages) setPage(totalPages); }, [page, totalPages]);
  const pagedRows = filteredRows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  async function onUpload(e) {
    setError("");
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const parsed = [];
    for (const file of files) {
      try {
        if (file.name.toLowerCase().endsWith(".json")) {
          const text = await file.text();
          const json = JSON.parse(text);
          if (json?.type === "FeatureCollection") {
            setDistrictGeoJson(json);
            continue;
          }
        } else {
          const text = await file.text();
          const rec = detectAndParse(file.name, text);
          if (rec) parsed.push(rec);
        }
      } catch (err) {
        setError(err.message || "Failed to read file");
      }
    }
    setStore((prev) => mergeStore(prev, parsed));
  }

  const hasData = Boolean(disease);

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="sidebarTitle">Surveillance</div>
        <div className="sidebarSub">New dashboard project (separate folder)</div>
        <nav className="navLinks">
          <button type="button" className={`navBtn ${sectionPage === "Overview" ? "active" : ""}`} onClick={() => setSectionPage("Overview")}>Overview Page</button>
          <button type="button" className={`navBtn ${sectionPage === "Analysis" ? "active" : ""}`} onClick={() => setSectionPage("Analysis")}>Analysis Page</button>
          <button type="button" className={`navBtn ${sectionPage === "Detailed Data" ? "active" : ""}`} onClick={() => setSectionPage("Detailed Data")}>Detailed Data Page</button>
        </nav>
        <div className="noteBox">Uses only values parsed from uploaded CSV files. No sample data injected.</div>
      </aside>

      <main className="main">
        <header className="header">
          <div>
            <h1>Disease Surveillance and Forecast Dashboard</h1>
            <p className="mutedText">Built in `D:\\DHS\\One Health Mission\\Surveillance` using the visualization style as reference only.</p>
          </div>
          <div className="pill">{new Date().toLocaleString()}</div>
        </header>

        <section className="panel" id="upload">
          <div className="panelHeader"><h2>Upload CSV Files</h2><span className="mutedText">Select Disease Master, P/L Forecast, P/L MasterData, and Testing Technique CSVs</span></div>
          <input type="file" accept=".csv,.json" multiple onChange={onUpload} />
          <div className="mutedText smallText">Map file: {districtGeoJson ? "Meghalaya districts loaded" : "Upload `meghalaya_districts.json` or place it in `public/`"}</div>
          {error ? <div className="errorText">{error}</div> : null}
        </section>

        <section className="panel">
          <div className="filters">
            <label><span>Form</span><select value={form} onChange={(e) => setForm(e.target.value)}><option>P-Form</option><option>L-Form</option><option>Testing Technique</option></select></label>
            <label><span>Disease</span><select value={disease} onChange={(e) => setDisease(e.target.value)}>{diseaseOptions.length ? diseaseOptions.map((d) => <option key={d}>{d}</option>) : <option value="">No data</option>}</select></label>
            <label><span>Year</span><select value={year} onChange={(e) => setYear(e.target.value)}><option>All</option><option>2024</option><option>2025</option><option>2026</option></select></label>
            <label><span>District</span><select value={district} onChange={(e) => setDistrict(e.target.value)}>{districtOptions.map((d) => <option key={d}>{d}</option>)}</select></label>
            {form === "P-Form" ? (
              pVariants.length > 1 ? (
                <label><span>Scenario</span><select value={String(scenarioIndex)} onChange={(e) => setScenarioIndex(Number(e.target.value))}>{pVariants.map((v, i) => <option key={`${v.fileName}-${i}`} value={i}>{Math.round(num(v.scenarioGrowth) * 100)}%</option>)}</select></label>
              ) : <div className="placeholder">{p ? `Scenario Growth: ${Math.round(num(p.scenarioGrowth) * 100)}%` : "Upload P forecast data"}</div>
            ) : null}
          </div>
        </section>

        {!hasData ? (
          <section className="panel emptyPanel"><h2>No data loaded</h2><p className="mutedText">Upload your CSV files. The dashboard will display the parsed values from those files only.</p></section>
        ) : (
          <>
            {sectionPage === "Overview" ? (
            <section className="sectionBlock" id="overview">
              <div className="sectionHeader">
                <h2 className="sectionTitle">Overview Section</h2>
                <div className="sectionHeaderRight">
                  <span className="mutedText">{form} | {disease} | {year} | {district}</span>
                  <button type="button" onClick={() => setSectionPage("Analysis")}>Go To Analysis</button>
                </div>
              </div>
              <div className="overviewGrid">
                <section className="panel">
                  <div className="panelHeader"><h2>Key Metrics</h2></div>
                  <div className="kpiGrid mini">
                    <div className="kpi"><span>Total Cases / Positives</span><strong>{fmt(summary.total)}</strong></div>
                    <div className="kpi"><span>{form === "Testing Technique" ? "Overall Positivity" : "Total Deaths"}</span><strong>{form === "Testing Technique" ? `${summary.positivity.toFixed(2)}%` : fmt(summary.deaths)}</strong></div>
                    <div className="kpi"><span>2026 Forecast</span><strong>{fmt(summary.forecast)}</strong></div>
                    <div className="kpi"><span>High-Risk Districts</span><strong>{summary.highRisk}</strong></div>
                  </div>
                </section>
                <section className="panel">
                  <div className="panelHeader"><h2>Top 5 Districts Affected</h2><span className="mutedText">{top5Config.subtitle}</span></div>
                  <div className="top5List compact">
                    {top5Config.rows.map((r, i) => (
                      <div className="top5Item" key={`${r.district}-${i}`}>
                        <div className="top5Left">
                          <div className="top5Rank">{i + 1}</div>
                          <div>
                            <div className="top5Name">{r.district}</div>
                            <div className="mutedText">Peak: {r.peakMonth || "-"}</div>
                          </div>
                        </div>
                        <div className="top5Value">{fmt(r.value)}</div>
                      </div>
                    ))}
                    {!top5Config.rows.length ? <div className="mutedText">No district rows for current filters.</div> : null}
                  </div>
                </section>
                <section className="panel overviewMapPanel">
                  <div className="panelHeader"><h2>Meghalaya District Map</h2><span className="mutedText">Click district to filter</span></div>
                  {districtMapOption ? (
                    <Chart
                      option={districtMapOption}
                      height={235}
                      mapConfig={{ name: "meghalaya_districts", geoJson: districtGeoJson }}
                      onChartClick={(params) => {
                        if (params?.componentType !== "series") return;
                        const clicked = clean(params.name);
                        if (!clicked) return;
                        const exact = districtOptions.find((d) => districtNameKey(d) === districtNameKey(clicked));
                        if (exact) setDistrict(exact);
                      }}
                    />
                  ) : <div className="mutedText">Map file not loaded. Upload `meghalaya_districts.json`.</div>}
                </section>
              </div>
            </section>
            ) : null}

            {sectionPage === "Analysis" ? (
            <section className="sectionBlock" id="analysis">
              <div className="sectionHeader">
                <h2 className="sectionTitle">Analysis Section</h2>
                <div className="sectionHeaderRight">
                  <label className="chartSelect">
                    <span className="mutedText">Visual</span>
                    <select value={analysisVisual} onChange={(e) => setAnalysisVisual(e.target.value)}>
                      <option>Monthly Trend</option>
                      <option>Deaths / TPR Trend / Stacked</option>
                      <option>District Trend</option>
                      <option>Top District Forecast</option>
                      <option>District Heatmap</option>
                    </select>
                  </label>
                  <button type="button" onClick={() => setSectionPage("Detailed Data")}>Go To Detailed Data</button>
                </div>
              </div>
              <section className="panel">
                {analysisVisual === "Monthly Trend" ? <><div className="panelHeader"><h2>Monthly Trend (2024-2026 Forecast)</h2></div><Chart option={lineOption} height={320} /></> : null}
                {analysisVisual === "Deaths / TPR Trend / Stacked" ? (
                  <>
                    <div className="panelHeader"><h2>{form === "P-Form" ? "Deaths Trend" : form === "L-Form" ? "TPR Trend" : "Testing Techniques Used (Stacked)"}</h2></div>
                    {form === "Testing Technique" ? (
                      techniqueStackOption.series?.length ? <Chart option={techniqueStackOption} height={320} /> : <div className="mutedText">No technique rows for current filters.</div>
                    ) : (
                      <Chart option={auxOption} height={320} />
                    )}
                  </>
                ) : null}
                {analysisVisual === "District Trend" ? (
                  <>
                    <div className="panelHeader">
                      <h2>District Trend Graph</h2>
                      <label className="chartSelect">
                        <span className="mutedText">District</span>
                        <select value={trendDistrict} onChange={(e) => setTrendDistrict(e.target.value)}>
                          {trendDistrictOptions.length ? trendDistrictOptions.map((d) => <option key={d} value={d}>{d}</option>) : <option value="All">No district data</option>}
                        </select>
                      </label>
                    </div>
                    <Chart option={districtTrendOption} height={320} />
                  </>
                ) : null}
                {analysisVisual === "Top District Forecast" ? <><div className="panelHeader"><h2>Top District Forecast (2026)</h2></div><Chart option={districtChartOption} height={320} /></> : null}
                {analysisVisual === "District Heatmap" ? <><div className="panelHeader"><h2>District x Month Heatmap</h2></div><Chart option={heatmapOption} height={340} /></> : null}
              </section>
            </section>
            ) : null}

            {sectionPage === "Detailed Data" ? (
              <>
                <section className="sectionBlock">
                  <section className="panel">
                    <div className="panelHeader"><h2>District Summary</h2><span className="mutedText">Values from parsed forecast rows</span></div>
                    <div className="tableWrap">
                      <table>
                        <thead><tr><th>District</th><th>Current</th><th>Forecast 2026</th><th>Aux</th><th>Peak Month</th><th>Risk</th></tr></thead>
                        <tbody>
                          {[...districtRows].sort((a, b) => b.forecast - a.forecast).map((r) => (
                            <tr key={r.district}>
                              <td>{r.district}</td><td>{fmt(r.current)}</td><td>{fmt(r.forecast)}</td><td>{fmt(r.aux)}</td><td>{r.peakMonth || "-"}</td><td><span className={`badge ${r.risk.toLowerCase()}`}>{r.risk}</span></td>
                            </tr>
                          ))}
                          {!districtRows.length ? <tr><td colSpan={6} className="mutedText">No district rows.</td></tr> : null}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </section>

                <section className="sectionBlock" id="table">
                  <div className="sectionHeader">
                    <h2 className="sectionTitle">Detailed Data Section</h2>
                    <div className="sectionHeaderRight">
                      <span className="mutedText">Expanded rows from uploaded files only</span>
                      <button type="button" onClick={() => setSectionPage("Overview")}>Back To Overview</button>
                    </div>
                  </div>
                  <section className="panel">
                    <div className="searchRow">
                      <label><span>Search</span><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Month, district, risk, source" /></label>
                    </div>
                    <div className="tableWrap">
                      <table>
                        <thead><tr><th>Year</th><th>Month</th><th>District</th><th>Cases/Positive</th><th>Deaths</th><th>Forecast</th><th>Risk</th><th>Source</th><th>Technique</th></tr></thead>
                        <tbody>
                          {pagedRows.map((r, i) => (
                            <tr key={`${r.year}-${r.month}-${r.district}-${i}`}>
                              <td>{r.year}</td><td>{r.month}</td><td>{r.district}</td><td>{fmt(r.cases)}</td><td>{fmt(r.deaths)}</td><td>{fmt(r.forecast)}</td><td>{r.risk}</td><td>{r.source}</td><td>{r.technique || "-"}</td>
                            </tr>
                          ))}
                          {!pagedRows.length ? <tr><td colSpan={9} className="mutedText">No rows match current filters.</td></tr> : null}
                        </tbody>
                      </table>
                    </div>
                    <div className="pager">
                      <span className="mutedText">Rows: {filteredRows.length}</span>
                      <div className="pagerControls">
                        <button onClick={() => setPage(1)} disabled={page <= 1}>First</button>
                        <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}>Prev</button>
                        <span>Page {page} / {totalPages}</span>
                        <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages}>Next</button>
                        <button onClick={() => setPage(totalPages)} disabled={page >= totalPages}>Last</button>
                      </div>
                    </div>
                  </section>
                </section>
              </>
            ) : null}
          </>
        )}
      </main>
    </div>
  );
}
