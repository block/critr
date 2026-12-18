import type { Angle } from '../../src/discovery.ts';
import { type buildHeuristicAngles, isMetaToolRemark, type SearchBoard } from './angles.ts';

function parseAngles(text: string) {
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;
  const parsed: { angles?: Partial<Angle>[] } = JSON.parse(jsonMatch[0]);
  if (!Array.isArray(parsed.angles) || !parsed.angles.length) return null;
  return parsed.angles
    .slice(0, 3)
    .map((a, idx) => ({
      id: `angle_llm_${idx}`,
      label: String(a.label || `Angle ${idx + 1}`).slice(0, 32),
      query: String(a.query || '')
        .trim()
        .slice(0, 70),
      rationale: String(a.rationale || '').slice(0, 90)
    }))
    .filter((a) => a.query.length >= 3);
}

// Optional LLM synthesis when OPENAI_API_KEY or ANTHROPIC_API_KEY is configured
export async function maybeSynthesizeWithLLM(
  board: SearchBoard,
  baseSynthesis: ReturnType<typeof buildHeuristicAngles>,
  extraPrompt = ''
): Promise<Angle[] | null> {
  const openaiKey = process.env.OPENAI_API_KEY;
  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  if (!openaiKey && !anthropicKey) return null;

  const segments = (board.critiques || [])
    .flatMap((c) => c.segments || [])
    .filter((s) => s.text && !isMetaToolRemark(s.text));

  const keeps = segments
    .filter((s) => s.stance !== 'avoid')
    .map((s) => s.text.trim())
    .slice(0, 24);
  const avoids = segments
    .filter((s) => s.stance === 'avoid')
    .map((s) => s.text.trim())
    .slice(0, 12);

  const prompt = [
    `You are a creative director helping expand a moodboard titled "${board.title || 'Untitled'}".`,
    `Board palette mood: ${baseSynthesis.colorTerms.join(', ') || 'neutral'}.`,
    keeps.length ? `What the designer likes across references:\n- ${keeps.join('\n- ')}` : '',
    avoids.length ? `What to avoid:\n- ${avoids.join('\n- ')}` : '',
    extraPrompt ? `Additional steer from designer: "${extraPrompt}"` : '',
    `Return ONLY valid JSON: {"angles":[{"label":"2-3 word label","query":"3 to 5 concrete visual search keywords combining multiple traits","rationale":"short 8-word reason"}]} with exactly 3 distinct queries optimized for visual moodboard search (Cosmos, Openverse). Keep queries short (3-5 words) and visually specific.`
  ]
    .filter(Boolean)
    .join('\n\n');

  try {
    let text = '';
    if (anthropicKey) {
      const resp = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'x-api-key': anthropicKey,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          model: process.env.CRITR_LLM_MODEL || 'claude-3-5-haiku-latest',
          max_tokens: 450,
          messages: [{ role: 'user', content: prompt }]
        }),
        signal: AbortSignal.timeout(10000)
      });
      if (resp.ok) {
        const data = await resp.json();
        text = data.content?.[0]?.text || '';
      }
    } else if (openaiKey) {
      const resp = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openaiKey}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          model: process.env.CRITR_LLM_MODEL || 'gpt-4o-mini',
          response_format: { type: 'json_object' },
          messages: [{ role: 'user', content: prompt }],
          max_tokens: 450
        }),
        signal: AbortSignal.timeout(10000)
      });
      if (resp.ok) {
        const data = await resp.json();
        text = data.choices?.[0]?.message?.content || '';
      }
    }
    return parseAngles(text);
  } catch {
    return null;
  }
}
