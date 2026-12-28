import { NextResponse } from "next/server";
import * as cheerio from "cheerio";

const SIMAK_URL =
  "https://simak.ipb.ac.id/Publik/JadwalKuliah?StrataID=2&TahunSemesterID=117&MayorID=237";
const CACHE_REVALIDATE = 3600;
const DEFAULT_SKS = 3;

const SKS_MAP: Record<string, number> = {
  KOM120G: 2,
  KOM1304: 2,
  KOM1315: 2,
  KOM1326: 2,
  KOM1398: 2,
  KOM133A: 2,
  KOM2202: 2,
  KOM120I: 2,
};

interface Session {
  tipe: string;
  paralel: number;
  hari: string;
  jam_mulai: string;
  jam_selesai: string;
  ruangan: string;
}

interface Course {
  kode: string;
  nama: string;
  sks: number;
  semester: number;
  paralel: Session[];
}

export async function GET() {
  try {
    const response = await fetch(SIMAK_URL, {
      next: { revalidate: CACHE_REVALIDATE },
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const html = await response.text();
    const $ = cheerio.load(html);

    let currentDay = "";
    const courses: Course[] = [];

    $("table tbody tr").each((_, el) => {
      const td = $(el).find("td");

      if (td.length === 1) {
        currentDay = $(td.eq(0)).text().trim().replace(/'/g, "");
      } else if (td.length >= 8) {
        const jamRaw = td.eq(0).text().trim();
        const matkulRaw = td.eq(1).text().trim();
        const tipeKelasRaw = td.eq(2).text().trim();
        const ruangan = td.eq(4).text().trim();
        const semester = parseInt(td.eq(7).text().trim());

        if (!isNaN(semester) && jamRaw && matkulRaw && tipeKelasRaw) {
          const [kode, ...namaArr] = matkulRaw.split("-");
          const kodeMatkul = kode?.trim();
          const namaMatkul = namaArr.join("-").trim();

          const [tipe, paralelStr] = tipeKelasRaw.split("/");
          const paralelNum = parseInt(paralelStr);
          const jamParts = jamRaw.split("-");
          
          if (!kodeMatkul || !tipe || isNaN(paralelNum) || jamParts.length !== 2) {
            return;
          }

          const [jamMulai, jamSelesai] = jamParts;
          const jamMulaiClean = jamMulai?.trim();
          const jamSelesaiClean = jamSelesai?.trim();

          if (!jamMulaiClean || !jamSelesaiClean || !/^\d{1,2}:\d{2}$/.test(jamMulaiClean) || !/^\d{1,2}:\d{2}$/.test(jamSelesaiClean)) {
            return;
          }

          const sks = SKS_MAP[kodeMatkul] || DEFAULT_SKS;

          const session: Session = {
            tipe: tipe.trim(),
            paralel: paralelNum,
            hari: currentDay,
            jam_mulai: jamMulaiClean,
            jam_selesai: jamSelesaiClean,
            ruangan: ruangan,
          };

          const index = courses.findIndex(
            (m) => m.kode === kodeMatkul && m.semester === semester
          );

          if (index !== -1) {
            courses[index].paralel.push(session);
          } else {
            courses.push({
              kode: kodeMatkul,
              nama: namaMatkul,
              sks,
              semester,
              paralel: [session],
            });
          }
        }
      }
    });

    return NextResponse.json(courses);
  } catch {
    return NextResponse.json(
      { error: "Gagal mengambil data dari SIMAK" },
      { status: 500 }
    );
  }
}