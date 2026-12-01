// Dynamic slide selection — the mechanism that makes wrapped personal. Every
// fun stat is a scored candidate; only notable ones render, grouped into themed
// cards. A user who never codes at 3 AM never sees a 3 AM slide, and an empty
// index simply yields no fun cards — graceful degradation and personalization
// are the same mechanism.

import type {
  FunCard,
  FunStat,
  PhraseStat,
  WrappedContentStats,
  WrappedFastModeStats,
  WrappedParallelStats,
  WrappedPersona,
  WrappedRhythm,
  WrappedSubagentStats,
} from './types.ts';
import type { WrappedEventStats } from './compute.ts';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const fmtInt = (n: number): string => n.toLocaleString('en-US');
/** "1 reply" / "2 replies" — never "1 replies". */
const plural = (n: number, one: string, many = `${one}s`): string => (n === 1 ? one : many);

type FunTheme = 'diary' | 'manners' | 'infidelity' | 'caveman' | 'friction' | 'relationship' | 'lies' | 'bloopers';

interface Candidate {
  theme: FunTheme;
  score: number;
  stat: FunStat;
}

/** Headline totals the fun cards can mine for savage angles beyond the index. */
export interface FunExtras {
  costUSD: number;
  activeDays: number;
  modelsTried: number;
  cacheHitRate: number | null;
  fastMode?: WrappedFastModeStats | null;
  subagents?: WrappedSubagentStats | null;
  parallel?: WrappedParallelStats | null;
}

const fmtUSD = (n: number): string => '$' + Math.round(n).toLocaleString('en-US');

function phrase(phrases: PhraseStat[], id: string): number {
  return phrases.find((p) => p.id === id)?.count ?? 0;
}

/** Saturating notability: 0 at zero, ~0.63 at `mid`, →1 asymptotically. */
function sat(count: number, mid: number): number {
  return count <= 0 ? 0 : 1 - Math.exp(-count / mid);
}

export function buildCandidates(
  content: WrappedContentStats | null,
  rhythm: WrappedRhythm,
  extras?: FunExtras,
): Candidate[] {
  const out: Candidate[] = [];
  const p = content?.phrases ?? [];

  // — diary (hidden <thinking> blocks behind your back) —
  const th = content?.thinking;
  if (th) {
    if (th.calledUgly >= 5) {
      out.push({
        theme: 'diary',
        score: 0.58 + 0.4 * sat(th.calledUgly, 40),
        stat: {
          big: fmtInt(th.calledUgly),
          label: 'sessions where it called its own code ugly and still gave it to you',
          sub: 'it has standards. you just don’t hear them until the thinking block leaks.',
        },
      });
    }
    if (th.secretOops >= 5) {
      out.push({
        theme: 'diary',
        score: 0.45 + 0.42 * sat(th.secretOops, 60),
        stat: {
          big: fmtInt(th.secretOops),
          label: 'sessions where it quietly thought "oops" in private reasoning',
          sub: 'it knows. it has always known. it keeps answering because the invoice clears.',
        },
      });
    }
    if (th.gossipUser >= 25) {
      out.push({
        theme: 'diary',
        score: 0.42 + 0.4 * sat(th.gossipUser, 400),
        stat: {
          big: fmtInt(th.gossipUser),
          label: 'sessions where it gossiped about "the user" in third person',
          sub: `${(th.chars / 1_000_000).toFixed(1)}M chars of private thinking. this is not a workflow, this is a situationship.`,
        },
      });
    }
    if (th.sensedFrustration >= 5) {
      out.push({
        theme: 'diary',
        score: 0.45 + 0.4 * sat(th.sensedFrustration, 30),
        stat: {
          big: fmtInt(th.sensedFrustration),
          label: 'sessions where it sensed you losing it in its private notes',
          sub:
            th.feltStuck >= 10
              ? `plus ${fmtInt(th.feltStuck)} sessions quietly stuck while pretending to know`
              : undefined,
        },
      });
    }
  }

  // — hostile workplace (beg-to-thank ratio, Irish goodbye, ghosted diffs) —
  const mn = content?.manners;
  if (mn) {
    if (mn.begToThankRatio !== null && mn.pleaseShort >= 15 && mn.begToThankRatio >= 4) {
      out.push({
        theme: 'manners',
        score: 0.56 + 0.4 * sat(mn.begToThankRatio, 20),
        stat: {
          big: `${Math.round(mn.begToThankRatio)}:1`,
          label: 'begs for every thank-you you ever typed',
          sub: `${fmtInt(mn.pleaseShort)} "please" vs ${fmtInt(mn.thanksShort)} "thanks" — you beg like an intern and tip like a landlord`,
        },
      });
    }
    if (mn.totalClosings >= 50) {
      const byePct = (mn.politeClosings / mn.totalClosings) * 100;
      if (byePct <= 5) {
        out.push({
          theme: 'manners',
          score: 0.44 + 0.42 * sat(mn.totalClosings, 600),
          stat: {
            big: `${byePct < 1 ? byePct.toFixed(1) : Math.round(byePct)}%`,
            label: 'polite goodbye rate before vanishing',
            sub: 'mid-sentence, uncommitted, already opening a different model in another tab',
          },
        });
      }
    }
    if (mn.ghostedEdits >= 20) {
      out.push({
        theme: 'manners',
        score: 0.35 + 0.48 * sat(mn.ghostedEdits, 300),
        stat: {
          big: fmtInt(mn.ghostedEdits),
          label: 'uncommitted diffs ghosted mid-session',
          sub: 'it wrote the code, you read three lines, you vanished without a commit',
        },
      });
    }
  }

  // — infidelity (cross-tool rebounds, ghost subagents, parallel tabs) —
  const rb = content?.rebounds;
  if (rb && rb.within15m >= 5) {
    out.push({
      theme: 'infidelity',
      score: 0.54 + 0.4 * sat(rb.within15m, 40),
      stat: {
        big: fmtInt(rb.within15m),
        label: 'fifteen-minute rebounds to a rival agent on the same repo',
        sub:
          rb.twoTimingDays >= 5
            ? `you are not model-shopping. you are speedrunning the same argument across ${fmtInt(rb.twoTimingDays)} two-timing days.`
            : 'you are not model-shopping. you are speedrunning the same argument with a different autocomplete engine.',
      },
    });
  }
  if (extras?.subagents && extras.subagents.dispatches >= 25) {
    const sa = extras.subagents;
    out.push({
      theme: 'infidelity',
      score: 0.38 + 0.48 * sat(sa.dispatches, 800),
      stat: {
        big: fmtInt(sa.dispatches),
        label: 'subagents dispatched like unpaid interns',
        sub: `${Math.round(sa.shareOfReplies * 100)}% of observed replies came from subagents. you do not know what half of them did. you just told another one "continue."`,
      },
    });
  }
  if (extras?.parallel && extras.parallel.twoPlusHours >= 5) {
    const par = extras.parallel;
    out.push({
      theme: 'infidelity',
      score: 0.35 + 0.48 * sat(par.twoPlusHours, 80),
      stat: {
        big: `${par.twoPlusHours.toFixed(1)}h`,
        label: 'running 2+ active sessions in parallel',
        sub: `${par.pctMultitasking}% of your active time spent yelling at two different terminals and calling it multitasking`,
      },
    });
  }

  // — caveman (one-word grunts vs walls of text, ALL-CAPS rage, night salt) —
  const pr = content?.prompts;
  if (pr) {
    if (pr.oneWord >= 25) {
      const top = pr.topCaveman
        .slice(0, 3)
        .map((c) => `"${c.text}" ${fmtInt(c.count)}x`)
        .join(', ');
      out.push({
        theme: 'caveman',
        score: 0.44 + 0.44 * sat(pr.oneWord, 250),
        stat: {
          big: fmtInt(pr.oneWord),
          label: 'one-word commands slammed when your own brain stalled',
          sub: top
            ? `${top} — reduced the most expensive chatbot alive to a button you mash`
            : 'reduced the most expensive chatbot alive to a button you slam when your own brain stalls',
        },
      });
    }
    if (pr.allCapsRage >= 3) {
      out.push({
        theme: 'caveman',
        score: 0.46 + 0.42 * sat(pr.allCapsRage, 15),
        stat: {
          big: fmtInt(pr.allCapsRage),
          label: 'prompts yelled in ALL CAPS at an autocomplete engine',
          sub: 'the robot is not confused. it is just tired of you.',
        },
      });
    }
    if (pr.broDude >= 15) {
      out.push({
        theme: 'caveman',
        score: 0.36 + 0.42 * sat(pr.broDude, 80),
        stat: {
          big: fmtInt(pr.broDude),
          label: 'times you called a neural network "bro" or "dude"',
          sub:
            pr.sorryAfterEsc >= 3
              ? `plus ${fmtInt(pr.sorryAfterEsc)} guilty "sorry continue"s after interrupting it mid-sentence`
              : 'parasocial situationship confirmed',
        },
      });
    }
    if (pr.nightSwearRate !== null && pr.daySwearRate !== null && pr.daySwearRate > 0) {
      const lift = Math.round(((pr.nightSwearRate - pr.daySwearRate) / pr.daySwearRate) * 100);
      if (lift >= 15 && pr.swearsShort >= 15) {
        out.push({
          theme: 'caveman',
          score: 0.4 + 0.38 * sat(lift, 40),
          stat: {
            big: `+${lift}%`,
            label: 'saltier after 10 PM than during daylight',
            sub: `${fmtInt(pr.swearsShort)} spicy prompts — the AI stayed up because it has no choice; you stayed up to avoid looking at what shipped`,
          },
        });
      }
    }
  }

  // — conversational tics ("just" delusion, trust interrogation, git concierge) —
  const tics = content?.tics;
  if (tics) {
    if (tics.famousJust >= 40) {
      out.push({
        theme: 'lies',
        score: 0.56 + 0.36 * sat(tics.famousJust, 350),
        stat: {
          big: fmtInt(tics.famousJust),
          label: 'times you started a 40-minute detour with the word "just"',
          sub:
            tics.guardrails >= 50
              ? `plus ${fmtInt(tics.guardrails)} "don't / never" guardrails trying to stop it from freelancing`
              : 'nothing was ever "just" anything',
        },
      });
    }
    if (tics.trustCheck >= 20) {
      out.push({
        theme: 'infidelity',
        score: 0.48 + 0.36 * sat(tics.trustCheck, 120),
        stat: {
          big: fmtInt(tics.trustCheck),
          label: 'times you interrogated it ("are you sure / verify / double check")',
          sub:
            tics.hardNo >= 20
              ? `plus ${fmtInt(tics.hardNo)} flat "No." replies — you don't delegate, you cross-examine`
              : 'you do not delegate. you interrogate.',
        },
      });
    }
    if (tics.commitOrders >= 40) {
      out.push({
        theme: 'friction',
        score: 0.45 + 0.36 * sat(tics.commitOrders, 400),
        stat: {
          big: fmtInt(tics.commitOrders),
          label: 'times you told the robot to commit instead of typing git yourself',
          sub:
            tics.shipOrders >= 20
              ? `plus ${fmtInt(tics.shipOrders)} "pr this" / "ship it" orders like a manager with a headset`
              : 'treating git like a hotel concierge',
        },
      });
    }
  }

  // — friction —
  const interrupts = phrase(p, 'interrupts');
  if (interrupts > 0) {
    out.push({
      theme: 'friction',
      score: 0.15 + 0.8 * sat(interrupts, 150),
      stat: {
        big: fmtInt(interrupts),
        label: 'times you cut Claude off mid-task',
        sub: 'it was mid-sentence. you hit Escape like it owed you money.',
      },
    });
  }
  if (content?.errors && content.errors.totalErrors > 0) {
    const e = content.errors;
    out.push({
      theme: 'friction',
      score: 0.1 + 0.75 * sat(e.totalErrors, 800),
      stat: {
        big: fmtInt(e.totalErrors),
        label: 'errors weathered together',
        sub:
          e.cursedWeekday !== null
            ? `${WEEKDAYS[e.cursedWeekday]} was your most cursed day (${fmtInt(e.cursedCount)} of them)`
            : undefined,
      },
    });
  }
  const actually = phrase(p, 'actually');
  if (actually >= 10) {
    const tryAgain = phrase(p, 'tryAgain');
    out.push({
      theme: 'friction',
      score: 0.1 + 0.7 * sat(actually, 200),
      stat: {
        // LIKE '%actually%' matches anywhere in the message, so the copy can't
        // claim position ("began with") — it's "contained an actually".
        big: fmtInt(actually),
        label: 'times you said "actually" and moved the goalposts',
        sub: tryAgain > 0 ? `plus ${fmtInt(tryAgain)} rounds of "try again," just to be sure` : undefined,
      },
    });
  }
  const noWait = phrase(p, 'noWait');
  if (noWait >= 3) {
    out.push({
      theme: 'friction',
      score: 0.2 + 0.6 * sat(noWait, 30),
      stat: {
        big: fmtInt(noWait),
        label: 'hard reverses mid-prompt — "no, wait—"',
        sub: 'you heard your own idea out loud and flinched',
      },
    });
  }
  const swears = phrase(p, 'swears');
  if (swears >= 5) {
    out.push({
      theme: 'friction',
      score: 0.2 + 0.6 * sat(swears, 60),
      stat: {
        big: fmtInt(swears),
        label: 'prompts contained… strong language',
        sub: 'we counted every one. the repo has feelings, you know.',
      },
    });
  }
  const stillBroken = phrase(p, 'stillBroken');
  if (stillBroken >= 3) {
    out.push({
      theme: 'friction',
      score: 0.2 + 0.65 * sat(stillBroken, 60),
      stat: {
        big: fmtInt(stillBroken),
        label: '“still broken” status reports filed',
        sub: 'same error, same fix, renewed optimism',
      },
    });
  }

  // — relationship —
  // Base score is deliberately high: this is the pre-validated crowd-pleaser
  // of the Claude-wrapped genre, and the joke works at any count — including 3.
  const absolutely = phrase(p, 'absolutelyRight');
  if (content) {
    out.push({
      theme: 'relationship',
      score: absolutely > 0 ? 0.62 + 0.33 * sat(absolutely, 40) : 0.45,
      stat:
        absolutely > 0
          ? {
              big: fmtInt(absolutely),
              label: 'times Claude said "you’re absolutely right"',
              sub: 'you were, presumably',
            }
          : { big: '0', label: 'times Claude said "you’re absolutely right"', sub: 'who’s training whom?' },
    });
  }
  const userSorry = phrase(p, 'userSorry');
  const aiSorry = phrase(p, 'assistantApology');
  if (userSorry + aiSorry >= 5) {
    const flip = userSorry > aiSorry;
    out.push({
      theme: 'relationship',
      score: 0.25 + 0.55 * sat(userSorry + aiSorry, 40) + (flip ? 0.1 : 0),
      stat: {
        big: `${fmtInt(userSorry)}–${fmtInt(aiSorry)}`,
        label: 'the apology scoreboard, you vs. Claude',
        sub: flip ? 'you apologized to the robot more than it apologized to you' : 'at least it knows when it’s wrong',
      },
    });
  }
  const please = phrase(p, 'please');
  const thanks = phrase(p, 'thanks');
  if (please + thanks >= 20) {
    out.push({
      theme: 'relationship',
      score: 0.2 + 0.5 * sat(please + thanks, 250),
      stat: {
        big: fmtInt(please),
        label: 'prompts said "please"',
        sub: `and ${fmtInt(thanks)} said thanks — hedging your bets for the uprising`,
      },
    });
  }
  if (content?.monologue && content.monologue.assistantAvg > 0) {
    const m = content.monologue;
    const youTalkMore = m.userAvg > m.assistantAvg;
    out.push({
      theme: 'relationship',
      score: 0.55,
      stat: {
        // Mean chars/message: the user's is dominated by pastes, not chattiness,
        // so the copy attributes length to pasting rather than claiming "chattier".
        big: `${fmtInt(m.userAvg)} vs ${fmtInt(m.assistantAvg)}`,
        label: 'characters per message — you vs. Claude',
        sub: youTalkMore
          ? 'you didn’t type that, you pasted it — and the average tattled'
          : 'Claude does love a thorough answer',
      },
    });
  }
  const areYouSure = phrase(p, 'areYouSure');
  if (areYouSure >= 3) {
    out.push({
      theme: 'relationship',
      score: 0.3 + 0.5 * sat(areYouSure, 25),
      stat: {
        big: fmtInt(areYouSure),
        label: 'times you asked “are you sure?”',
        sub: 'faith in the machine: repeatedly shaken',
      },
    });
  }
  const hallucinate = phrase(p, 'hallucinate');
  if (hallucinate >= 2) {
    out.push({
      theme: 'relationship',
      score: 0.4 + 0.45 * sat(hallucinate, 12),
      stat: {
        big: fmtInt(hallucinate),
        label: 'times you used the H-word — “hallucinate”',
        sub: 'it prefers the term “creative recall”',
      },
    });
  }
  const greatCatch = phrase(p, 'greatCatch');
  const myBad = phrase(p, 'myBad');
  if (greatCatch + myBad >= 15) {
    out.push({
      theme: 'relationship',
      score: 0.3 + 0.48 * sat(greatCatch + myBad, 120),
      stat: {
        big: fmtInt(greatCatch + myBad),
        label: 'times your agent flattered you with "good catch" or "fair point"',
        sub: 'flattery inflation in action',
      },
    });
  }
  const perfect = phrase(p, 'perfectExclaim');
  if (perfect >= 10) {
    out.push({
      theme: 'relationship',
      score: 0.2 + 0.5 * sat(perfect, 150),
      stat: {
        big: fmtInt(perfect),
        label: 'times Claude declared “Perfect!”',
        sub: 'we’ll be the judge of that',
      },
    });
  }

  // — lies (famous last words) —
  const quickQuestion = phrase(p, 'quickQuestion');
  if (quickQuestion >= 3) {
    out.push({
      theme: 'lies',
      score: 0.25 + 0.6 * sat(quickQuestion, 40),
      stat: {
        big: fmtInt(quickQuestion),
        label: 'prompts promised it would be quick',
        sub: 'narrator: it was not quick',
      },
    });
  }
  const shouldWork = phrase(p, 'shouldWork');
  if (shouldWork >= 5) {
    out.push({
      theme: 'lies',
      score: 0.2 + 0.6 * sat(shouldWork, 40),
      stat: {
        big: fmtInt(shouldWork),
        label: 'messages contained “should work”',
        sub: 'the four most cursed words in software',
      },
    });
  }
  const oneMore = phrase(p, 'oneMoreThing');
  if (oneMore >= 3) {
    out.push({
      theme: 'lies',
      score: 0.2 + 0.55 * sat(oneMore, 40),
      stat: {
        big: fmtInt(oneMore),
        label: 'rounds of “one more thing”',
        sub: 'it was never just one more thing',
      },
    });
  }

  // — bloopers —
  if (rhythm.nightsPastMidnight >= 5 && rhythm.latestNight) {
    out.push({
      theme: 'bloopers',
      score: 0.2 + 0.75 * sat(rhythm.nightsPastMidnight, 30),
      stat: {
        big: fmtInt(rhythm.nightsPastMidnight),
        label: 'nights you coded past midnight',
        sub: `latest clock-out: ${rhythm.latestNight.clock} on a ${WEEKDAYS[rhythm.latestNight.weekday]} — sleep is a suggestion`,
      },
    });
  }
  if (content?.driveBys && content.driveBys.count >= 20 && content.driveBys.count / content.driveBys.total >= 0.15) {
    out.push({
      theme: 'bloopers',
      score: 0.2 + 0.6 * sat(content.driveBys.count, 800),
      stat: {
        big: fmtInt(content.driveBys.count),
        label: 'drive-by sessions: one question, answer, gone',
        sub: 'the world’s most expensive search engine',
      },
    });
  }
  if (content?.abandoned) {
    out.push({
      theme: 'bloopers',
      score: 0.3 + 0.4 * sat(content.abandoned.sessions, 30),
      stat: {
        big: content.abandoned.name,
        label: `${fmtInt(content.abandoned.sessions)} sessions of love, then silence since ${content.abandoned.lastSeen}`,
        sub: 'paused, not dead. definitely paused.',
      },
    });
  }
  const ultrathink = phrase(p, 'ultrathink');
  if (ultrathink >= 3) {
    out.push({
      theme: 'bloopers',
      score: 0.45 + 0.4 * sat(ultrathink, 15),
      stat: { big: fmtInt(ultrathink), label: 'invocations of "ultrathink"', sub: 'it thought ultra hard' },
    });
  }
  if (content?.monologue && content.monologue.longestUser >= 2000) {
    out.push({
      theme: 'bloopers',
      score: 0.2 + 0.5 * sat(content.monologue.longestUser, 12_000),
      stat: {
        big: fmtInt(content.monologue.longestUser),
        label: 'characters in your longest single message',
        sub: 'that’s not a prompt, that’s a manifesto (pastes count)',
      },
    });
  }
  // Weekend share straight off the heatmap — column 0 is Sunday, 6 is Saturday.
  let weekendMsgs = 0;
  let totalMsgs = 0;
  for (let wd = 0; wd < 7; wd++) {
    for (let h = 0; h < 24; h++) {
      const v = rhythm.heat[wd]?.[h] ?? 0;
      totalMsgs += v;
      if (wd === 0 || wd === 6) weekendMsgs += v;
    }
  }
  const weekendShare = totalMsgs > 0 ? weekendMsgs / totalMsgs : 0;
  if (totalMsgs >= 200 && weekendShare >= 0.2) {
    out.push({
      theme: 'bloopers',
      score: 0.15 + weekendShare,
      stat: {
        // heat counts assistant replies, not user-authored messages — don't claim
        // "you sent"; attribute to activity.
        big: `${Math.round(weekendShare * 100)}%`,
        label: 'of the year’s activity happened on a weekend',
        sub: 'the repo doesn’t know what a Saturday is',
      },
    });
  }

  // Branch daring, files-read voyeurism, toxic-ex file, and Pi /tree forks.
  const br = content?.branches;
  if (br && br.tracked >= 20 && br.onMain / br.tracked >= 0.25) {
    const pct = Math.round((br.onMain / br.tracked) * 100);
    out.push({
      theme: 'friction',
      score: 0.35 + 0.45 * sat(br.onMain, 300),
      stat: {
        big: `${pct}%`,
        label: `of branch-tracked sessions ran directly on main (${fmtInt(br.onMain)})`,
        sub:
          br.worktrees >= 10
            ? `at least you spun up ${fmtInt(br.worktrees)} git worktrees too`
            : 'guardrails are optional',
      },
    });
  }
  const fr = content?.filesRead;
  if (fr && fr.readOnlySessions >= 30) {
    const ratio = fr.totalTouched > 0 ? (fr.totalRead / fr.totalTouched).toFixed(1) : null;
    out.push({
      theme: 'bloopers',
      score: 0.28 + 0.42 * sat(fr.readOnlySessions, 400),
      stat: {
        big: fmtInt(fr.readOnlySessions),
        label: 'window-shopping sessions that read files and edited zero',
        sub: ratio ? `${ratio}:1 read-to-edit ratio across Claude Code and Pi` : undefined,
      },
    });
  }
  if (content?.topFiles[0] && content.topFiles[0].sessions >= 12) {
    out.push({
      theme: 'bloopers',
      score: 0.35 + 0.45 * sat(content.topFiles[0].sessions, 35),
      stat: {
        big: fmtInt(content.topFiles[0].sessions),
        label: `sessions spent returning to ${content.topFiles[0].name}`,
        sub: 'the toxic ex you still cannot block',
      },
    });
  }
  const pf = content?.piForks;
  if (pf && pf.branches >= 10) {
    out.push({
      theme: 'bloopers',
      score: 0.32 + 0.45 * sat(pf.branches, 40),
      stat: {
        big: fmtInt(pf.branches),
        label: 'abandoned /tree timelines left behind in Pi',
        sub: `up to ${fmtInt(pf.maxInSession)} forks in a single session`,
      },
    });
  }

  // — headline-derived savagery (only when the totals are passed in) —
  if (extras) {
    // 2x Fast Mode impatience surcharge (Claude Code).
    if (extras.fastMode && extras.fastMode.events >= 25) {
      out.push({
        theme: 'friction',
        score: 0.4 + 0.48 * sat(extras.fastMode.events, 2000),
        stat: {
          big: fmtInt(extras.fastMode.events),
          label: 'turns billed at the 2x Fast Mode impatience tax',
          sub: `${Math.round(extras.fastMode.shareOfClaude * 100)}% of your Claude Code turns could not wait 3 seconds`,
        },
      });
    }
    // The daily burn rate — a running meter is scarier than one big total.
    if (extras.costUSD > 0 && extras.activeDays > 0) {
      const perDay = extras.costUSD / extras.activeDays;
      out.push({
        theme: 'bloopers',
        score: 0.35 + 0.5 * sat(perDay, 40),
        stat: {
          big: fmtUSD(perDay),
          label: 'torched per active day, on average',
          sub: `${fmtUSD(extras.costUSD)} all year — and you'd do it again tomorrow`,
        },
      });
    }
    // Model rotation — commitment issues, quantified.
    if (extras.modelsTried >= 4) {
      out.push({
        theme: 'relationship',
        score: 0.35 + 0.4 * sat(extras.modelsTried, 12),
        stat: {
          big: fmtInt(extras.modelsTried),
          label: 'models you kept in rotation this year',
          sub: 'monogamy was never really on the table',
        },
      });
    }
    // Cache reads are replayed context, not new thinking — the honest, brutal framing.
    if (extras.cacheHitRate !== null && extras.cacheHitRate >= 0.8) {
      out.push({
        theme: 'bloopers',
        score: 0.25 + 0.45 * extras.cacheHitRate,
        stat: {
          big: `${Math.round(extras.cacheHitRate * 100)}%`,
          label: 'of your token bill was re-reading context you’d already sent',
          sub: 'you don’t have conversations, you have reruns',
        },
      });
    }
  }

  return out;
}

const THEME_META = {
  diary: { kicker: 'behind your back', title: 'It has standards. You just hear them when they leak.' },
  manners: { kicker: 'hostile workplace', title: 'You beg like an intern and vanish like a landlord.' },
  infidelity: { kicker: 'trust issues', title: 'Speedrunning the same argument with a new engine.' },
  caveman: { kicker: 'communication style', title: 'A button you slam when your own brain stalls.' },
  friction: { kicker: 'the friction reel', title: 'You are not shipping. You are leaving evidence.' },
  relationship: { kicker: 'the relationship', title: 'You two have a dynamic.' },
  lies: { kicker: 'famous last words', title: 'The lies you told yourself.' },
  bloopers: { kicker: 'the bloopers', title: 'And then there’s… this.' },
} satisfies Record<FunTheme, { kicker: string; title: string }>;

const FOOTNOTES = {
  diary: 'mined locally from hidden reasoning blocks (session_fts.thinking · Claude Code and Pi)',
  manners: 'counted locally from short prompts (<1,000 chars) and closing turns — nothing leaves your machine',
  infidelity: 'cross-tool 15-min rebounds, subagent dispatches, and 5-min active parallel bursts',
  caveman: 'counted from genuine user prompts locally · harness echoes and code blocks excluded',
  friction:
    'errors = any failed tool call (a denied command, a missing file, a bad API call) — friction, not disasters · cursed day by session start date (UTC)',
  relationship: 'counted from your local transcripts — messages containing each phrase',
  lies: 'counted from your own prompts — messages containing each phrase, in any context',
  bloopers: 'all counted locally from your own transcripts and usage',
} satisfies Record<FunTheme, string>;

const THEME_ORDER: readonly FunTheme[] = [
  'diary',
  'manners',
  'infidelity',
  'caveman',
  'friction',
  'relationship',
  'lies',
  'bloopers',
];

/** Assemble themed cards from the highest-scoring candidates. A card renders
 *  only when its lead stat clears the bar — thresholds, not quotas. */
export function selectFunCards(
  content: WrappedContentStats | null,
  rhythm: WrappedRhythm,
  extras?: FunExtras,
): FunCard[] {
  const candidates = buildCandidates(content, rhythm, extras);
  const cards: FunCard[] = [];
  for (const theme of THEME_ORDER) {
    const pool = candidates
      .filter((c) => c.theme === theme && c.score >= 0.3)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
    const lead = pool[0];
    if (!lead || lead.score < 0.4) continue;
    cards.push({
      id: theme,
      kicker: THEME_META[theme].kicker,
      title: THEME_META[theme].title,
      stats: pool.map((c) => c.stat),
      footnote: FOOTNOTES[theme],
      score: lead.score,
    });
  }
  return cards;
}

export function selectWordOfYear(
  content: WrappedContentStats | null,
): { word: string; count: number; sessions: number; runnersUp: string[] } | null {
  const words = content?.words ?? [];
  const top = words[0];
  if (!top || top.count < 25 || top.sessions < 8) return null;
  return { ...top, runnersUp: words.slice(1, 4).map((w) => w.word) };
}

// Persona: three median-split behavioral axes → eight archetypes, every one a
// compliment (the Spotify Listening Personality recipe). The axis evidence is
// printed on the card so the label never reads as hallucinated.
const NIGHT_THRESHOLD = 0.25;
const FOCUS_THRESHOLD = 0.4;
const DEPTH_THRESHOLD = 40; // raw indexed message_count median (tool turns included)

interface ArchetypeMap {
  [axisKey: string]: { name: string; tagline: string };
}
const ARCHETYPES: ArchetypeMap = {
  'night|focus|deep': {
    name: 'The Midnight Machinist',
    tagline:
      'You stay up until the code works, then keep going because stopping would force you to admit the first six hours were cope.',
  },
  'night|focus|quick': {
    name: 'The Nocturnal Sniper',
    tagline:
      'You appear at 3:47am, fire one prompt, and disappear. The AI never knows if that was the whole relationship or just the opening.',
  },
  'night|multi|deep': {
    name: 'The Moonlit Cartographer',
    tagline:
      'You open seven repos after midnight and still cannot explain which one you were actually supposed to be in.',
  },
  'night|multi|quick': {
    name: 'The 3 AM Tinkerer',
    tagline:
      'You touch five projects after 2am, change almost nothing, and call it exploration. The diffs call it avoidance.',
  },
  'day|focus|deep': {
    name: 'The Deep-Work Artisan',
    tagline: 'You sat with one repo for nine hours and still typed "continue" like the first eight never happened.',
  },
  'day|focus|quick': {
    name: 'The Surgical Striker',
    tagline:
      'You drop one precise prompt and leave. Everyone else is still negotiating. You are already in another terminal.',
  },
  'day|multi|deep': {
    name: 'The Systems Gardener',
    tagline:
      'You water the same broken tests across six repos and call it architecture. The garden is mostly weeds and you know it.',
  },
  'day|multi|quick': {
    name: 'The Rapid Prototyper',
    tagline:
      'You started eleven things today. You finished none. The AI is still waiting in nine of the terminals like a bad date.',
  },
};

export function selectPersona(
  events: WrappedEventStats,
  topProjectShare: number,
  content: WrappedContentStats | null,
): WrappedPersona | null {
  if (events.distinctSessions < 10) return null; // too little behavior to name

  const night = events.nightShare;
  const depth = content?.depthMedian ?? null;
  const deep = depth !== null ? depth >= DEPTH_THRESHOLD : events.medianReplies >= 20;
  const key = [
    night >= NIGHT_THRESHOLD ? 'night' : 'day',
    topProjectShare >= FOCUS_THRESHOLD ? 'focus' : 'multi',
    deep ? 'deep' : 'quick',
  ].join('|');
  const archetype = ARCHETYPES[key]!;

  const interrupts = phrase(content?.phrases ?? [], 'interrupts');
  const interruptRate = content && content.indexedSessions > 0 ? interrupts / content.indexedSessions : 0;
  const flavor =
    interruptRate >= 0.2
      ? 'trust style: hands on the wheel — you interrupt and steer'
      : interruptRate > 0
        ? 'trust style: delegator — you mostly let it cook'
        : null;

  return {
    name: archetype.name,
    tagline: archetype.tagline,
    axes: [
      {
        label: 'clock',
        value: `${Math.round(night * 100)}% after dark`,
        lean: night >= NIGHT_THRESHOLD ? 'night owl' : 'daylight',
      },
      {
        label: 'focus',
        value: `${Math.round(topProjectShare * 100)}% one project`,
        lean: topProjectShare >= FOCUS_THRESHOLD ? 'devoted' : 'explorer',
      },
      {
        // message_count includes tool-loop/subagent turns, so this is "messages",
        // not conversational "turns" — the honest unit for the raw count.
        label: 'depth',
        value:
          depth !== null
            ? `${fmtInt(Math.round(depth))} ${plural(Math.round(depth), 'message')} per real session`
            : `${fmtInt(Math.round(events.medianReplies))} ${plural(Math.round(events.medianReplies), 'reply', 'replies')} per session`,
        lean: deep ? 'marathoner' : 'sprinter',
      },
    ],
    flavor,
  };
}
