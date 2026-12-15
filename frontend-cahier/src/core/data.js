const byOrder = (a, b) => (a.display_order ?? 0) - (b.display_order ?? 0) || (a.id ?? 0) - (b.id ?? 0);

const groupBy = (rows, key) => {
  const map = new Map();
  for (const row of rows) {
    const k = row[key];
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(row);
  }
  for (const list of map.values()) list.sort(byOrder);
  return map;
};

export function semesterNumeral(name) {
  const m = String(name || "").match(/(\d+)(?:\s*[-–]\s*(\d+))?/);
  if (!m) return "";
  return m[2] ? `${m[1]}–${m[2]}` : m[1];
}

export function yearNumeral(name) {
  const m = String(name || "").match(/\d+/);
  return m ? m[0] : "";
}

const CONTENT_TYPES = ["td", "cours", "videos", "sessions", "exams", "other"];
export function contentTypes(value) {
  const set = new Set(
    String(value || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
  return CONTENT_TYPES.filter((t) => set.has(t));
}

const LINK_TYPES = new Set(["telegram", "drive", "classroom", "other"]);
const linkType = (t) => (LINK_TYPES.has(t) ? t : "other");

export function buildCatalog(raw) {
  const data = raw || {};
  const links = (data.links || []).map((l) => ({ ...l, type: linkType(l.type), kind: "link", tags: contentTypes(l.content_type) }));
  const linksByCourse = groupBy(links, "course_id");
  const yearsByProgram = groupBy(data.years || [], "program_id");
  const semestersByYear = groupBy(data.semesters || [], "year_id");
  const placementsBySemester = groupBy(data.courses || [], "semester_id");

  const programs = [...(data.programs || [])].sort(byOrder);
  const placements = [];
  const courseById = new Map();
  const programTree = programs.map((program) => ({
    ...program,
    years: (yearsByProgram.get(program.id) || []).map((year) => ({
      ...year,
      numeral: yearNumeral(year.name),
      semesters: (semestersByYear.get(year.id) || []).map((semester) => {
        const sem = { ...semester, numeral: semesterNumeral(semester.name) };
        sem.courses = (placementsBySemester.get(semester.id) || []).map((c) => {
          const placement = {
            id: c.id,
            placementId: c.placement_id ?? c.id,
            code: c.code || "",
            name: c.name || "",
            isOptional: !!c.is_optional,
            displayOrder: c.display_order ?? 0,
            links: linksByCourse.get(c.id) || [],
            program,
            year,
            semester: sem,
          };
          placements.push(placement);
          if (!courseById.has(c.id)) courseById.set(c.id, placement);
          return placement;
        });
        return sem;
      }),
    })),
  }));

  const extraLinksBySection = groupBy(
    (data.extra_links || []).map((l) => ({ ...l, type: linkType(l.type), kind: "extra_link", tags: contentTypes(l.content_type) })),
    "section_id",
  );
  const extraSections = [...(data.extra_sections || [])].sort(byOrder).map((s) => ({ ...s, links: extraLinksBySection.get(s.id) || [] }));

  const linkIndex = new Map();
  for (const l of links) linkIndex.set(`link:${l.id}`, l);
  for (const s of extraSections) for (const l of s.links) linkIndex.set(`extra_link:${l.id}`, l);

  return {
    linkIndex,
    programs: programTree,
    placements,
    courseById,
    extraSections,
    programBySlug: new Map(programTree.map((p) => [p.slug, p])),
    counts: { courses: courseById.size, links: links.length },
  };
}

export function placementsOf(catalog, courseId) {
  return catalog.placements.filter((p) => p.id === courseId);
}
