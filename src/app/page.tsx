"use client";

import { useState, useMemo, useEffect } from "react";
import {
  ChevronDown,
  Search,
  Lock,
  LockOpen,
  MapPin,
} from "lucide-react";

type TipeKegiatan = "K" | "P" | "R";
type PilihanUser = Record<string, Record<TipeKegiatan, number>>;

const parseTime = (timeStr: string) => {
  if (!timeStr) return 0;
  const [h, m] = timeStr.split(":").map(Number);
  return h * 60 + m;
};

const isOverlap = (s1: any, s2: any) => {
  if (!s1?.hari || !s2?.hari || !s1?.jam_mulai || !s1?.jam_selesai || !s2?.jam_mulai || !s2?.jam_selesai)
    return false;
  const hari1 = s1.hari.replace(/'/g, "");
  const hari2 = s2.hari.replace(/'/g, "");
  if (hari1 !== hari2) return false;
  return (
    parseTime(s1.jam_mulai) < parseTime(s2.jam_selesai) &&
    parseTime(s1.jam_selesai) > parseTime(s2.jam_mulai)
  );
};

export default function KrsSimulatorGacor() {
  const [semester, setSemester] = useState(4);
  const [pilihan, setPilihan] = useState<PilihanUser>({});
  const [dataJadwal, setDataJadwal] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [expandedPreview, setExpandedPreview] = useState<
    Record<string, boolean>
  >({});

  const [savedCombos, setSavedCombos] = useState<any[]>([]);
  const [comboIndex, setComboIndex] = useState(0);
  const [lastGeneratedKeys, setLastGeneratedKeys] = useState<string>("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [toastMsg, setToastMsg] = useState<{
    title: string;
    desc: string;
    visible: boolean;
  } | null>(null);
  const [modeParalel, setModeParalel] = useState<"paket" | "bebas">("paket");
  const [lockedMatkul, setLockedMatkul] = useState<Set<string>>(new Set());
  const [searchTerm, setSearchTerm] = useState("");
  const [showOnlySelected, setShowOnlySelected] = useState(false);

   useEffect(() => {
     const controller = new AbortController();
     async function fetchData() {
       try {
         const res = await fetch("/api/jadwal", { signal: controller.signal });
         if (!res.ok) throw new Error(`HTTP ${res.status}`);
         const data = await res.json();
         if (Array.isArray(data)) setDataJadwal(data);
         else setDataJadwal([]);
       } catch (err) {
         if (err instanceof Error && err.name !== "AbortError") {
           console.error("Gagal fetch:", err);
         }
         setDataJadwal([]);
       } finally {
         setIsLoading(false);
       }
     }
     fetchData();
     return () => controller.abort();
   }, []);

  const showToast = (title: string, desc: string) => {
    setToastMsg({ title, desc, visible: true });
    setTimeout(() => {
      setToastMsg((prev) => (prev ? { ...prev, visible: false } : null));
    }, 5000);
  };

  const matkulSemesterIni = useMemo(() => {
    if (!Array.isArray(dataJadwal)) return [];
    return dataJadwal.filter((m) => m.semester === semester);
  }, [dataJadwal, semester]);



  const toggleLock = (kode: string) => {
    setLockedMatkul((prev) => {
      const next = new Set(prev);
      if (next.has(kode)) next.delete(kode);
      else next.add(kode);
      return next;
    });
  };

  const handleGenerateAI = () => {
    const selectedKodes = Object.keys(pilihan);
    if (selectedKodes.length === 0) {
      showToast(
        "Pilih Matkul Dulu",
        "Silakan klik mata kuliah di sebelah kiri terlebih dahulu.",
      );
      return;
    }

    const freeMatkuls = selectedKodes.filter((k) => !lockedMatkul.has(k));
    const lockedPilihan: any = {};
    selectedKodes
      .filter((k) => lockedMatkul.has(k))
      .forEach((k) => {
        lockedPilihan[k] = pilihan[k];
      });

    if (freeMatkuls.length === 0) {
      showToast(
        "Semua Terkunci 🔒",
        "Tidak ada matkul bebas untuk di-generate. Buka kunci setidaknya satu matkul.",
      );
      return;
    }

    const currentKeys =
      freeMatkuls.sort().join(",") +
      "|" +
      modeParalel +
      "|locked:" +
      Object.keys(lockedPilihan).sort().join(",");

    if (currentKeys === lastGeneratedKeys && savedCombos.length > 0) {
      const nextIdx = (comboIndex + 1) % savedCombos.length;
      setComboIndex(nextIdx);
      setPilihan({ ...lockedPilihan, ...savedCombos[nextIdx] });
      return;
    }

    setIsGenerating(true);

    setTimeout(() => {
      const targetMatkuls = matkulSemesterIni.filter((m) =>
        freeMatkuls.includes(m.kode),
      );

      const lockedActiveList: any[] = [];
      Object.keys(lockedPilihan).forEach((kode) => {
        const matkul = matkulSemesterIni.find((m) => m.kode === kode);
        if (!matkul) return;
        Object.entries(lockedPilihan[kode]).forEach(([tipe, pNo]) => {
          const sesi = matkul.paralel.find(
            (p: any) => p.tipe === tipe && p.paralel === pNo,
          );
          if (sesi)
            lockedActiveList.push({
              ...sesi,
              startMin: parseTime(sesi.jam_mulai),
              endMin: parseTime(sesi.jam_selesai),
              cleanHari: sesi.hari.replace(/'/g, ""),
            });
        });
      });

      const isOverlapFast = (s1: any, s2: any) => {
        if (!s1.cleanHari || !s2.cleanHari || s1.cleanHari !== s2.cleanHari)
          return false;
        return s1.startMin < s2.endMin && s1.endMin > s2.startMin;
      };

      const checkListOverlap = (newSessions: any[], activeList: any[]) => {
        for (const ns of newSessions) {
          for (const act of activeList) {
            if (isOverlapFast(ns, act)) return true;
          }
        }
        return false;
      };

       const scoreCombo = (combo: any) => {
         let score = 0;
         const hariSet = new Set<string>();
         let totalJamMulai = 0;
         let sessionCount = 0;
         const allKodes = { ...lockedPilihan, ...combo };
         Object.keys(allKodes).forEach((kode) => {
           const matkul = matkulSemesterIni.find((m) => m.kode === kode);
           if (!matkul || !Array.isArray(matkul.paralel)) return;
           Object.entries(allKodes[kode]).forEach(([tipe, pNo]) => {
             const sesi = matkul.paralel.find(
               (p: any) => p.tipe === tipe && p.paralel === pNo,
             );
             if (!sesi || !sesi.hari) return;
             hariSet.add(sesi.hari.replace(/'/g, ""));
             totalJamMulai += parseTime(sesi.jam_mulai);
             sessionCount++;
           });
         });
         score -= hariSet.size * 300;
         if (sessionCount > 0) score -= Math.floor(totalJamMulai / sessionCount);
         return score;
       };

      const validCombos: any[] = [];
      const MAX_COMBOS = 120;
      const MAX_ITER = 300000;
      let iterations = 0;
      const startTime = performance.now();

      const prepped = targetMatkuls.map((m) => {
        const allTipes = Array.from(
          new Set(m.paralel.map((p: any) => p.tipe)),
        ) as string[];
        const cleanedParalel = m.paralel.map((p: any) => ({
          ...p,
          startMin: parseTime(p.jam_mulai),
          endMin: parseTime(p.jam_selesai),
          cleanHari: p.hari.replace(/'/g, ""),
        }));
        return { ...m, allTipes, paralel: cleanedParalel };
      });

      if (modeParalel === "paket") {
        const backtrack = (
          index: number,
          activeList: any[],
          currentPilihan: any,
        ) => {
          if (validCombos.length >= MAX_COMBOS) return;
          if (iterations++ > MAX_ITER || performance.now() - startTime > 3000)
            return;
          if (index === prepped.length) {
            validCombos.push({
              pilihan: currentPilihan,
              score: scoreCombo(currentPilihan),
            });
            return;
          }
          const matkul = prepped[index];
          const expectedTipes = new Set(matkul.allTipes);
          const unikParalels = Array.from(
            new Set(matkul.paralel.map((p: any) => p.paralel)),
          ) as number[];
          const shuffled = [...unikParalels].sort(() => Math.random() - 0.5);
          for (const pNo of shuffled) {
            const sesiPaket = matkul.paralel.filter(
              (p: any) => p.paralel === pNo,
            );
            const paketTipes = new Set(sesiPaket.map((p: any) => p.tipe));
            if (
              paketTipes.size !== expectedTipes.size ||
              ![...expectedTipes].every((t) => paketTipes.has(t))
            )
              continue;
            if (checkListOverlap(sesiPaket, activeList)) continue;
            const formatPilihan: any = {};
            sesiPaket.forEach((s: any) => {
              formatPilihan[s.tipe] = pNo;
            });
            backtrack(index + 1, [...activeList, ...sesiPaket], {
              ...currentPilihan,
              [matkul.kode]: formatPilihan,
            });
          }
        };
        backtrack(0, [...lockedActiveList], {});
      } else {
        interface Task {
          kode: string;
          tipe: string;
          options: any[][];
        }
        const tasks: Task[] = [];
        prepped.forEach((m) => {
          m.allTipes.forEach((tipe: string) => {
            const sesiTipe = m.paralel.filter((p: any) => p.tipe === tipe);
            const unikParalels = Array.from(
              new Set(sesiTipe.map((p: any) => p.paralel)),
            ) as number[];
            const options = unikParalels.map((pNo) =>
              sesiTipe.filter((p: any) => p.paralel === pNo),
            );
            tasks.push({ kode: m.kode, tipe, options });
          });
        });
        const backtrack = (
          taskIdx: number,
          activeList: any[],
          currentPilihan: any,
        ) => {
          if (validCombos.length >= MAX_COMBOS) return;
          if (iterations++ > MAX_ITER || performance.now() - startTime > 3000)
            return;
          if (taskIdx === tasks.length) {
            validCombos.push({
              pilihan: currentPilihan,
              score: scoreCombo(currentPilihan),
            });
            return;
          }
          const task = tasks[taskIdx];
          const shuffled = [...task.options].sort(() => Math.random() - 0.5);
          for (const sesiParalel of shuffled) {
            if (!sesiParalel.length || checkListOverlap(sesiParalel, activeList)) continue;
            const pNo = sesiParalel[0].paralel;
            backtrack(taskIdx + 1, [...activeList, ...sesiParalel], {
              ...currentPilihan,
              [task.kode]: {
                ...(currentPilihan[task.kode] || {}),
                [task.tipe]: pNo,
              },
            });
          }
        };
        backtrack(0, [...lockedActiveList], {});
      }

      validCombos.sort((a, b) => b.score - a.score);
      const sortedPilihans = validCombos.map((c) => c.pilihan);

      setIsGenerating(false);

      if (sortedPilihans.length > 0) {
        setSavedCombos(sortedPilihans);
        setComboIndex(0);
        setLastGeneratedKeys(currentKeys);
        setPilihan({ ...lockedPilihan, ...sortedPilihans[0] });
      } else {
        setSavedCombos([]);
        setLastGeneratedKeys("");
        showToast(
          "Waduh 💥",
          "Tidak ada kombinasi valid ditemukan. Coba ubah pilihan matkul atau longgarkan kunci.",
        );
      }
    }, 50);
  };

   const jadwalAktif = useMemo(() => {
      const aktif: any[] = [];
      if (!matkulSemesterIni.length) return [];
      Object.keys(pilihan).forEach((kodeMatkul) => {
        const matkulData = matkulSemesterIni.find((m) => m.kode === kodeMatkul);
        if (!matkulData || !Array.isArray(matkulData.paralel)) return;
        const pilihanTipe = pilihan[kodeMatkul];
        if (!pilihanTipe) return;
        matkulData.paralel.forEach((sesi: any) => {
          if (!sesi?.jam_mulai || !sesi?.jam_selesai || !sesi?.tipe) return;
          const paralelDipilih = pilihanTipe[sesi.tipe as TipeKegiatan];
          if (paralelDipilih && sesi.paralel === paralelDipilih) {
            aktif.push({
              ...sesi,
              nama_matkul: matkulData.nama,
              kode: kodeMatkul,
            });
          }
        });
      });
      return aktif;
    }, [matkulSemesterIni, pilihan]);

  const days = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
  const startHour = 6;
  const endHour = 18;
  const hours = Array.from(
    { length: endHour - startHour + 1 },
    (_, i) => startHour + i,
  );
  const ROW_HEIGHT = 65;

   const calculatePosition = (jamMulai: string | undefined, jamSelesai: string | undefined) => {
      if (!jamMulai || !jamSelesai) return { top: 0, height: 0 };
      const startMins = parseTime(jamMulai);
      const endMins = parseTime(jamSelesai);
      if (startMins < 0 || endMins < 0 || endMins <= startMins) {
        return { top: 0, height: 0 };
      }
      const top = ((startMins - startHour * 60) / 60) * ROW_HEIGHT;
      const height = ((endMins - startMins) / 60) * ROW_HEIGHT;
      return { top: Math.max(0, top), height: Math.max(0, height) };
    };

  const toggleMatkul = (
    kode: string,
    matkulData: any,
    completelyBlocked: boolean = false,
  ) => {
    if (!kode || !matkulData) return;
    if (pilihan[kode]) {
      setPilihan((prev) => {
        const newPilihan = { ...prev };
        delete newPilihan[kode];
        return newPilihan;
      });
      setExpandedPreview((prev) => {
        const n = { ...prev };
        delete n[kode];
        return n;
      });
      return;
    }
    if (completelyBlocked) {
      const wasNotExpanded = !expandedPreview[kode];
      setExpandedPreview((prev) => ({ ...prev, [kode]: !prev[kode] }));
      if (wasNotExpanded) {
        showToast(
          "Mata Kuliah Bentrok!",
          "Semua paralel bertabrakan dengan jadwalmu. Silakan cek detail di bawah untuk strategi ulang.",
        );
      }
      return;
    }
    const jenisTersedia = Array.from(
      new Set(matkulData.paralel.map((p: any) => p.tipe)),
    ) as string[];
     const bestPilihan: any = {};
     for (const tipe of jenisTersedia) {
       const sesiTipeIni = matkulData.paralel.filter(
         (p: any) => p.tipe === tipe,
       );
       const unikParalels = Array.from(
         new Set(sesiTipeIni.map((p: any) => p.paralel)),
       ).sort() as number[];
       for (const pNo of unikParalels) {
         const sesiTarget = sesiTipeIni.filter((s: any) => s.paralel === pNo);
         let clashInParalel = false;
         for (const s of sesiTarget) {
           for (const active of jadwalAktif) {
             if (isOverlap(s, active)) {
               clashInParalel = true;
               break;
             }
           }
           if (clashInParalel) break;
         }
         if (!clashInParalel) {
           bestPilihan[tipe] = pNo;
           break;
         }
       }
     }
     if (Object.keys(bestPilihan).length > 0) {
       setPilihan((prev) => ({ ...prev, [kode]: bestPilihan }));
     }
  };

  const gantiParalel = (
    kode: string,
    matkulData: any,
    tipe: TipeKegiatan,
    val: number,
  ) => {
    if (!kode || !matkulData || !Array.isArray(matkulData.paralel)) return;
    const requestedSessions = matkulData.paralel.filter(
      (p: any) => p.tipe === tipe && p.paralel === val,
    );
    if (!requestedSessions.length) return;
    let clashingSession: any = null;
    for (const req of requestedSessions) {
      for (const active of jadwalAktif) {
        if (active.kode === kode && active.tipe === tipe) continue;
        if (isOverlap(req, active)) {
          clashingSession = active;
          break;
        }
      }
      if (clashingSession) break;
    }
    if (clashingSession) {
      showToast(
        "Jadwal Bentrok!",
        `Paralel ini bertabrakan dengan ${clashingSession?.nama_matkul || "Jadwal Lain"}.`,
      );
      return;
    }
    setPilihan((prev) => ({ ...prev, [kode]: { ...prev[kode], [tipe]: val } }));
  };

  const theme = {
    K: { bg: "bg-blue-100", border: "border-blue-300", text: "text-blue-900", dot: "bg-blue-600" },
    P: { bg: "bg-teal-100", border: "border-teal-300", text: "text-teal-900", dot: "bg-teal-600" },
    R: { bg: "bg-amber-100", border: "border-amber-300", text: "text-amber-900", dot: "bg-amber-600" },
  };

  if (isLoading)
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 font-sans">
        <div className="w-12 h-12 border-4 border-slate-200 border-t-blue-600 rounded-full animate-spin mb-4"></div>
        <p className="font-bold text-slate-600 tracking-tight">
          Menyinkronkan dari SIMAK IPB...
        </p>
      </div>
    );

  const totalSKS = Object.keys(pilihan).reduce(
    (acc, kode) =>
      acc + (matkulSemesterIni.find((m) => m.kode === kode)?.sks || 0),
    0,
  );

  const filteredMatkuls = matkulSemesterIni.filter((m) => {
    const matchSearch =
      m.nama.toLowerCase().includes(searchTerm.toLowerCase()) ||
      m.kode.toLowerCase().includes(searchTerm.toLowerCase());
    const matchFilter = !showOnlySelected || pilihan[m.kode];
    return matchSearch && matchFilter;
  });

  return (
    <div className="h-screen bg-slate-50 flex flex-col overflow-hidden">
      {toastMsg !== null && (
        <div
          className={`fixed top-8 left-1/2 z-[100] w-[90%] max-w-md transition-all duration-400 transform ${toastMsg.visible ? "-translate-x-1/2 translate-y-0 opacity-100" : "-translate-x-1/2 -translate-y-10 opacity-0 pointer-events-none"}`}
        >
          <div className="bg-slate-900 border border-slate-700 shadow-2xl rounded-xl p-4 flex gap-4 items-start">
            <div className="w-8 h-8 rounded-full bg-red-500/20 flex items-center justify-center shrink-0 mt-0.5">
              <svg
                className="w-4 h-4 text-red-400"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth="3"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                />
              </svg>
            </div>
            <div className="flex-1 pr-2">
              <h4 className="font-bold text-white tracking-tight leading-none mb-1.5">
                {toastMsg.title}
              </h4>
              <p className="text-[12px] text-slate-300 leading-relaxed font-medium">
                {toastMsg.desc}
              </p>
            </div>
            <button
              onClick={() => setToastMsg(null)}
              className="text-slate-500 hover:text-white transition-colors p-1"
            >
              <svg
                className="w-4 h-4"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
            </button>
          </div>
        </div>
      )}

      <nav className="bg-white border-b border-slate-200 sticky top-0 z-40">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 py-3 sm:py-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-6">
            <div className="flex items-center justify-between sm:justify-start gap-3 sm:gap-4">
              <h1 className="text-base sm:text-lg font-bold text-slate-900">KRS ILKOMERZ</h1>
              <div className="w-px h-6 bg-slate-300 hidden sm:block"></div>
              <div className="relative">
                <select
                  value={semester}
                  onChange={(e) => {
                    setSemester(Number(e.target.value));
                    setExpandedPreview({});
                    setPilihan({});
                    setLockedMatkul(new Set());
                    setSavedCombos([]);
                    setLastGeneratedKeys("");
                  }}
                  className="appearance-none px-2 sm:px-3 py-1.5 sm:py-2 pr-7 sm:pr-8 bg-white border border-slate-300 rounded-lg text-xs sm:text-sm font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value={4}>Semester 4</option>
                  <option value={6}>Semester 6</option>
                  <option value={8}>Semester 8</option>
                </select>
                <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3 sm:w-4 h-3 sm:h-4 text-slate-400 pointer-events-none" />
              </div>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-2 sm:gap-4">
              <div className="bg-slate-100 px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg">
                <span className="text-xs font-semibold text-slate-600">
                  {totalSKS} / 24 SKS
                </span>
              </div>

              <div className="flex items-center gap-1 bg-white border border-slate-300 rounded-lg p-1">
                <button
                  onClick={() => setModeParalel("paket")}
                  className={`px-2 sm:px-2.5 py-1 sm:py-1.5 text-[10px] sm:text-xs font-semibold rounded transition-all ${
                    modeParalel === "paket"
                      ? "bg-blue-100 text-blue-700"
                      : "text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  1 Paralel
                </button>
                <button
                  onClick={() => setModeParalel("bebas")}
                  className={`px-2 sm:px-2.5 py-1 sm:py-1.5 text-[10px] sm:text-xs font-semibold rounded transition-all ${
                    modeParalel === "bebas"
                      ? "bg-blue-100 text-blue-700"
                      : "text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  Bebas
                </button>
              </div>

              <button
                onClick={handleGenerateAI}
                disabled={isGenerating || Object.keys(pilihan).length === 0}
                className="px-3 sm:px-4 py-1.5 sm:py-2 bg-slate-900 text-white text-xs sm:text-sm font-semibold rounded-lg hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
              >
                {isGenerating ? "Meracik..." : "Buat Jadwal"}
              </button>
            </div>
          </div>
        </div>
      </nav>

      <div className="flex-1 max-w-[1440px] mx-auto w-full px-3 sm:px-6 py-3 sm:py-6 flex flex-col lg:grid lg:grid-cols-12 gap-4 sm:gap-6 overflow-hidden">
        <aside className="lg:col-span-3 flex flex-col gap-3 overflow-hidden">
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-semibold text-slate-900">Katalog Mata Kuliah</h2>
            <p className="text-xs text-slate-500">Semester {semester} · Kurikulum 2020</p>
          </div>

          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="text"
                placeholder="Cari mata kuliah atau kode..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-600"
              />
            </div>
            <button
              onClick={() => setShowOnlySelected(!showOnlySelected)}
              className={`flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border transition-all ${
                showOnlySelected
                  ? "bg-blue-50 border-blue-200 text-blue-700"
                  : "bg-white border-slate-300 text-slate-600 hover:bg-slate-50"
              }`}
            >
              <ChevronDown className="w-3 h-3" />
              Terpilih ({Object.keys(pilihan).length}/{matkulSemesterIni.length})
            </button>
          </div>

          <div className="flex-1 flex flex-col gap-2 overflow-y-auto lg:overflow-y-scroll scrollbar-thin">
            {filteredMatkuls.map((matkul) => {
              const diambil = !!pilihan[matkul.kode];
              const tipeTersedia = Array.from(
                new Set(matkul.paralel.map((p: any) => p.tipe)),
              ) as TipeKegiatan[];

              let isCompletelyBlocked = false;
              if (!diambil) {
                for (const tipe of tipeTersedia) {
                  const sesiTipeIni = matkul.paralel.filter(
                    (p: any) => p.tipe === tipe,
                  );
                  const unikParalels = Array.from(
                    new Set(sesiTipeIni.map((p: any) => p.paralel)),
                  ) as number[];
                  let foundSafe = false;
                  for (const pNo of unikParalels) {
                    const sesiTarget = sesiTipeIni.filter(
                      (s: any) => s.paralel === pNo,
                    );
                    let clashInParalel = false;
                    for (const s of sesiTarget) {
                      for (const active of jadwalAktif) {
                        if (isOverlap(s, active)) {
                          clashInParalel = true;
                          break;
                        }
                      }
                      if (clashInParalel) break;
                    }
                    if (!clashInParalel) {
                      foundSafe = true;
                      break;
                    }
                  }
                  if (!foundSafe) {
                    isCompletelyBlocked = true;
                    break;
                  }
                }
              }

              return (
                <div
                  key={matkul.kode}
                  className={`border rounded-lg transition-all ${
                    diambil
                      ? "bg-blue-50 border-blue-300"
                      : isCompletelyBlocked
                        ? "bg-white border-slate-300"
                        : "bg-white border-slate-300 hover:border-slate-400"
                  }`}
                >
                  <div className="p-3 flex items-start gap-3">
                    <button
                      onClick={() => toggleMatkul(matkul.kode, matkul, isCompletelyBlocked)}
                      className={`mt-0.5 w-4 h-4 rounded border-2 flex items-center justify-center transition-all ${
                        diambil
                          ? "bg-blue-600 border-blue-600"
                          : "bg-white border-slate-400"
                      }`}
                    >
                      {diambil && (
                        <svg className="w-3 h-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                      )}
                    </button>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-start gap-2 mb-1">
                        <span className="text-xs font-semibold text-blue-600">{matkul.kode} · {matkul.sks} SKS</span>
                      </div>
                      <p className="text-sm font-bold text-slate-900 leading-tight mb-2">{matkul.nama}</p>

                       {diambil && (
                         <div className="flex flex-col gap-2 pt-2 border-t border-slate-200">
                           {tipeTersedia.map((tipe) => {
                             const sesiTipeIni = matkul.paralel.filter((p: any) => p.tipe === tipe);
                             const selectedParalel = pilihan[matkul.kode]?.[tipe];
                             const info = selectedParalel !== undefined ? sesiTipeIni.find((s: any) => s.paralel === selectedParalel) : undefined;
                             const tipeLabel = tipe === "K" ? "KULIAH" : tipe === "P" ? "PRAKTIKUM" : "RESPONSI";
                             const tipeColor = tipe === "K" ? "bg-blue-100 text-blue-700" : tipe === "P" ? "bg-teal-100 text-teal-700" : "bg-amber-100 text-amber-700";
                             const unikParalels = Array.from(
                               new Set(sesiTipeIni.map((p: any) => p.paralel)),
                             ).sort() as number[];
                             
                             return (
                               <div key={tipe}>
                                 <div className="flex items-center gap-2 mb-1">
                                   <span className={`text-[9px] font-bold tracking-wider px-1.5 py-0.5 rounded ${tipeColor}`}>
                                     {tipeLabel}
                                   </span>
                                 </div>
                                 {unikParalels.length > 1 ? (
                                   <div className="relative">
                                     <select
                                       value={selectedParalel || 1}
                                       onChange={(e) => gantiParalel(matkul.kode, matkul, tipe as TipeKegiatan, Number(e.target.value))}
                                       className="w-full appearance-none px-2 py-1.5 text-[11px] bg-white border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-700"
                                     >
                                       {unikParalels.map((pNo) => {
                                         const sesiInfo = sesiTipeIni.find((s: any) => s.paralel === pNo);
                                         return (
                                           <option key={pNo} value={pNo}>
                                             {tipe}{pNo} · {sesiInfo?.hari}, {sesiInfo?.jam_mulai}–{sesiInfo?.jam_selesai}
                                           </option>
                                         );
                                       })}
                                     </select>
                                     <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-slate-400 pointer-events-none" />
                                   </div>
                                 ) : (
                                   <p className="text-[11px] text-slate-700 font-medium">
                                     {info ? `${tipe}${selectedParalel} · ${info.hari}, ${info.jam_mulai}–${info.jam_selesai} · ${info.ruangan}` : `${tipe} - tidak ada info`}
                                   </p>
                                 )}
                               </div>
                             );
                           })}
                         </div>
                       )}
                    </div>

                    {diambil && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleLock(matkul.kode);
                        }}
                        className={`mt-0.5 w-7 h-7 rounded border flex items-center justify-center transition-all ${
                          lockedMatkul.has(matkul.kode)
                            ? "bg-blue-600 border-blue-600 text-white"
                            : "bg-white border-slate-300 text-slate-400 hover:border-blue-400"
                        }`}
                      >
                        {lockedMatkul.has(matkul.kode) ? (
                          <Lock className="w-4 h-4" />
                        ) : (
                          <LockOpen className="w-4 h-4" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <p className="text-xs text-slate-500 pt-2 border-t border-slate-200">
            Menampilkan {filteredMatkuls.length} mata kuliah · {Object.keys(pilihan).length} terpilih
          </p>
        </aside>

        <main className="lg:col-span-9 flex flex-col gap-3 overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-0">
            <div className="flex flex-col gap-1">
              <h2 className="text-base font-semibold text-slate-900">Jadwal Kuliah Mingguan</h2>
              <p className="text-xs text-slate-500">Senin–Sabtu · 07:00–18:00</p>
            </div>

            <div className="flex items-center gap-3 sm:gap-4">
              <div className="flex items-center gap-2 sm:gap-3 text-[10px] sm:text-xs">
                <div className="flex items-center gap-1 sm:gap-1.5">
                  <div className="w-2 h-2 rounded-full bg-blue-600"></div>
                  <span className="text-slate-600 font-medium">Kuliah</span>
                </div>
                <div className="flex items-center gap-1 sm:gap-1.5">
                  <div className="w-2 h-2 rounded-full bg-teal-600"></div>
                  <span className="text-slate-600 font-medium">Praktikum</span>
                </div>
                <div className="flex items-center gap-1 sm:gap-1.5">
                  <div className="w-2 h-2 rounded-full bg-amber-600"></div>
                  <span className="text-slate-600 font-medium">Responsi</span>
                </div>
              </div>
            </div>
          </div>

          <div className="flex-1 bg-white border border-slate-300 rounded-lg overflow-hidden flex flex-col">
            <div className="bg-slate-100 border-b border-slate-300 grid grid-cols-7 h-8 sm:h-10">
              <div className="flex items-center justify-center border-r border-slate-300">
                <span className="text-[8px] sm:text-[10px] font-bold tracking-widest text-slate-600">WAKTU</span>
              </div>
              {days.map((day) => (
                <div key={day} className="flex items-center justify-center border-r border-slate-300 last:border-r-0">
                  <span className="text-[8px] sm:text-[10px] font-bold tracking-widest text-slate-600">{day.substring(0, 3).toUpperCase()}</span>
                </div>
              ))}
            </div>

            <div className="relative flex-1 overflow-hidden">
              <div className="absolute inset-0 grid grid-cols-7">
                <div className="border-r border-slate-200 relative">
                  {hours.map((h) => (
                    <div
                      key={h}
                      className="border-b border-slate-200 relative"
                      style={{ height: ROW_HEIGHT }}
                    >
                      <span className="absolute top-1 right-2 text-[11px] text-slate-400 font-medium">
                        {h.toString().padStart(2, "0")}:00
                      </span>
                    </div>
                  ))}
                </div>

                {days.map((day) => (
                  <div key={day} className="border-r border-slate-200 relative last:border-r-0">
                    {hours.map((h) => (
                      <div
                        key={h}
                        className="border-b border-slate-200"
                        style={{ height: ROW_HEIGHT }}
                      ></div>
                    ))}

                    {jadwalAktif
                      .filter((j) => j.hari.replace(/'/g, "") === day)
                      .map((kelas, idx) => {
                        const pos = calculatePosition(kelas.jam_mulai, kelas.jam_selesai);
                        const tipeTheme = theme[kelas.tipe as TipeKegiatan];
                        return (
                           <div
                            key={idx}
                            style={{ top: pos.top, height: pos.height }}
                            className={`absolute left-0.5 right-0.5 sm:left-1 sm:right-1 rounded ${tipeTheme.bg} ${tipeTheme.border} border-l-2 sm:border-l-4 p-1 sm:p-2 shadow-sm overflow-hidden`}
                          >
                            <p className={`text-[9px] sm:text-[11px] font-bold leading-tight mb-0.5 sm:mb-1 ${tipeTheme.text} line-clamp-2`}>
                              {kelas.nama_matkul}
                            </p>
                            <p className="text-[8px] sm:text-[10px] text-slate-600 font-medium hidden sm:block">
                              Kelas: {kelas.tipe}{kelas.paralel} · {kelas.tipe === "K" ? "Kuliah" : kelas.tipe === "P" ? "Praktikum" : "Responsi"}
                            </p>
                            <p className="text-[8px] sm:text-[10px] text-slate-500 mt-0.5 sm:mt-1 flex items-center gap-0.5 sm:gap-1">
                              <MapPin className="w-2 sm:w-3 h-2 sm:h-3 hidden sm:block" />
                              <span className="truncate">{kelas.jam_mulai}–{kelas.jam_selesai}</span>
                            </p>
                          </div>
                        );
                      })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
