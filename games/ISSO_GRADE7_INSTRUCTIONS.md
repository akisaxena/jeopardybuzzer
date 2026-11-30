# ISSO Grade 7 Study Games — Instructions for Making More

Use this file when asking Claude (or anyone) to create more study boards for
Arya's **SOF International Social Studies Olympiad (ISSO), Class 7** prep.

> Prompt to reuse: *"Read games/ISSO_GRADE7_INSTRUCTIONS.md and create N more
> ISSO Grade 7 games following it. Continue numbering from the last game."*

## 1. Goal

These are **learning tools first, games second**. Every clue should:

1. Match what she will actually see in the ISSO exam (content *and* question style).
2. Include an **explanation of why the answer is right**, plus a **memory hook**
   (mnemonic, story, picture, or "don't confuse with…" tip).

## 2. Source material

- Primary: the **MTG ISSO Workbook, Class 7** (photos in
  `~/Downloads/Arya_Social_Studies_Olympiad`, IMG_2101–IMG_2168). It follows the
  new NCERT *Exploring Society: India and Beyond* (NEP 2020 / NCF 2023).
  It has 14 chapters × 25 MCQs, an Achievers (HOTS) section per chapter, the
  2025 ISSO paper, and a Hints & Explanations answer key (IMG_2160–2168).
- To re-read the photos: convert with
  `sips -s format jpeg -Z 1600 IMG_x.HEIC --out x.jpg` and OCR with macOS Vision
  (a tiny Swift script using `VNRecognizeTextRequest`), or view the images directly.
- Workbook chapters:
  1. Climate and Geographical Diversity of India
  2. Understanding the Weather
  3. India's Agricultural Journey
  4. India and Its Neighbouring Countries
  5. Cities, States and the Rise of Empires
  6. The Age of Reorganisation
  7. The Gupta Era: A Legacy of Art, Science and Literature
  8. Empires and Kingdoms: 6th to 12th Century
  9. India – A Sacred Land
  10. The State and the Types of Governments
  11. The Constitution of India
  12. Barter, Money and the Banks
  13. Understanding Markets
  14. Infrastructure: Lifeline of India's Development

## 3. Exam rubric to follow (from SOF / MTG / workbook)

- 50 MCQs in 1 hour. Normal questions are 1 mark; **Achievers Section (HOTS)**
  questions are 3 marks each.
- About **70% Class 7 syllabus, 30% Class 6 syllabus**. Achievers questions come
  only from the current class.
- Sections: History, Geography, Social & Political Life / Economics, Achievers.
- The 2025 paper in the book used the *older* NCERT syllabus (Mughals, Bhakti,
  Delhi Sultanate, Earth/Air/Water, Democracy, Media, Markets). Old-syllabus
  topics are good for extra "past paper" boards.
- **Question styles to imitate** (spread them across each board):
  - Direct recall ("Who/What/Where…")
  - "Identify X" from 3–4 clues
  - Analogy ("Rice : Kharif :: Gram : ?")
  - Odd one out
  - Statement checks ("Which statement is INCORRECT?", true/false sets)
  - Match the columns
  - Chronological order / North-to-South order
  - Assertion–reason (Statement 1 / Statement 2)
  - Map or picture identification (describe it in words)
  - Fill in the blank / passage completion
  - Simple calculation (for example, interest)

## 4. Board format (same as `india-family-mix-01`)

- One folder per game: `games/isso-grade7-NN/game.json` (NN = 01, 02, …).
- **6 categories × 6 clues**, values **100–600**.
- Difficulty ladder: 100–200 = core recall; 300–400 = applied/"identify X";
  500–600 = **Achievers/HOTS style** (statements, matching, chronology,
  assertion–reason, traps).
- JSON shape:

```json
{
  "id": "isso-grade7-01",
  "name": "ISSO Grade 7 — Board 1: <Theme>",
  "createdAt": "2026-11-30T00:00:00Z",
  "categories": [
    { "name": "Category", "questions": [
      { "value": 100, "question": "…", "answer": "What is X? 🗺️\n\n💡 Why… 🧠 Memory hook…",
        "image": null, "answerImage": null }
    ]}
  ]
}
```

- **Answer field** = `"What is X? <emoji>"` + blank line + `💡` explanation
  (1–2 sentences on *why*) + `🧠` memory hook. Keep it under about 45 words so
  it fits on the TV. (The board shows line breaks: `white-space: pre-line` is set
  on `.answer` in `public/board/board.css` and `.a-text` in `public/host/host.css`.)
- No other fields are needed. The server checks: equal question counts per
  category, positive integer values, string question/answer.

## 5. Accuracy rules

- Use the workbook's answer key, but **fix known book errors** instead of
  copying them. Ones found so far:
  - Mawlynnong is in the **East** Khasi Hills.
  - Niyamgiri (Dongria Kondh) is in **Odisha**, not Jharkhand.
  - Kumbh Mela is held at **4** places (Prayagraj, Haridwar, Nashik, Ujjain).
  - Telephone was invented in **1876**; Alexander died at **32**, in **Babylon**.
  - India's road network is 2nd largest, **after the USA**.
  - The Constituent Assembly started with **389** members (299 after Partition)
    and **15** women.
  - The Siddis are a **Scheduled Tribe** (in some states), not a Scheduled Caste.
- Avoid clues whose "right answer" is disputed or depends on a shaky number.
  If you use a number, use the one in the workbook or NCERT.
- Every clue must have exactly one defensible answer.

## 6. Games made so far

| Game | Theme | Chapters |
|---|---|---|
| isso-grade7-01 | India's Geographical Diversity | 1 (+2) |
| isso-grade7-02 | Understanding the Weather and Climate | 2 (+1) |
| isso-grade7-03 | India's Agricultural Journey | 3 |
| isso-grade7-04 | India and Its Neighbours | 4 |
| isso-grade7-05 | Cities, States and the Rise of Empires | 5 |
| isso-grade7-06 | Age of Reorganisation and the Gupta Era | 6, 7 |
| isso-grade7-07 | Empires and Kingdoms, 6th–12th Century | 8 |
| isso-grade7-08 | India – A Sacred Land | 9 |
| isso-grade7-09 | The State, Governments and the Constitution | 10, 11 |
| isso-grade7-10 | Money, Markets and Infrastructure | 12, 13, 14 |
| isso-grade7-11 | Deep Dive: Reorganisation and the Gupta Golden Age | 6, 7 |
| isso-grade7-12 | Deep Dive: Temples, Kings and Invaders | 8 |
| isso-grade7-13 | Deep Dive: Democracy and the Constitution | 10, 11 |
| isso-grade7-14 | Deep Dive: Money, Banks and Markets | 12, 13 |
| isso-grade7-15 | Deep Dive: Infrastructure | 14 |
| isso-grade7-16 | Foundations: Geography | Class 6 + 2025-paper geography |
| isso-grade7-17 | Foundations: Early India and Culture | Class 6 history |
| isso-grade7-18 | Foundations: Governance, Work and Media | Class 6 civics + 2025-paper civics |
| isso-grade7-19 | 2025 Paper Replay: Medieval India | Old syllabus (lower priority) |
| isso-grade7-20 | Mock Exam A: Achievers Mix | All, HOTS only |
| isso-grade7-21 | Mock Exam B: Trap Spotter | All, HOTS only |

**How she uses them:** see `ISSO_GRADE7_STUDY_PLAN.md` for the learning method and the
week-by-week schedule.

**Ideas for the next batch:** more mock boards (20–21 style) for the final
week; second deep dives for Ch 1–4 and 9; a "miss list" board built from
whichever clues she keeps missing.
Don't repeat clues already used. Check the existing game.json files first.
The Class 6 boards were written from general knowledge of the new NCERT
*Exploring Society* Class 6 book (not from photos). If the Class 6 textbook is
available, check those boards against it.
