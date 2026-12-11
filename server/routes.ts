import type { Express, Request, Response } from 'express';
import { Type } from '@google/genai';
import { z } from 'zod';
import {
  EMBEDDING_MODEL,
  GeminiServiceError,
  SUPPORTED_TEXT_MODELS,
  UNTRUSTED_DATA_SECURITY_PREAMBLE,
  generateContentResilient,
  generateContentStreamResilient,
  getGeminiClient,
  isGeminiConfigured,
  normalizeGeminiError,
  safeParseJsonResponse,
  withRetry,
} from './geminiClient.ts';

const ModelSchema = z.enum(SUPPORTED_TEXT_MODELS).default('gemini-4-hydrogen');

const ChunkContextSchema = z.object({
  chunkId: z.string().min(1).max(120),
  documentId: z.string().min(1).max(120),
  documentName: z.string().min(1).max(260),
  pageNumber: z.number().int().positive().nullable().optional(),
  sectionHeading: z.string().max(260).nullable().optional(),
  sheetName: z.string().max(120).nullable().optional(),
  rowReference: z.string().max(120).nullable().optional(),
  text: z.string().min(1).max(20000),
});

function formatChunksForPrompt(chunks: Array<z.infer<typeof ChunkContextSchema>>): string {
  return chunks
    .map((c) => {
      const locationParts = [
        c.pageNumber ? `Page ${c.pageNumber}` : null,
        c.sectionHeading ? `Section: ${c.sectionHeading}` : null,
        c.sheetName ? `Sheet: ${c.sheetName}` : null,
        c.rowReference ? `Rows: ${c.rowReference}` : null,
      ]
        .filter(Boolean)
        .join(' | ');
      return `<chunk id="${c.chunkId}" document="${c.documentName}"${locationParts ? ` location="${locationParts}"` : ''}>\n${c.text}\n</chunk>`;
    })
    .join('\n\n');
}

function sendError(res: Response, err: unknown) {
  const normalized = normalizeGeminiError(err);
  if (normalized.status >= 500 && normalized.status !== 503 && normalized.status !== 504) {
    console.error(`[DocuMind API Error] ${normalized.code} (${normalized.status}):`, normalized.message, normalized.detail ?? '');
  }
  res.status(normalized.status).json({
    error: normalized.message,
    code: normalized.code,
    ...(normalized.detail ? { detail: normalized.detail } : {}),
  });
}

export function registerApiRoutes(app: Express) {
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      geminiConfigured: isGeminiConfigured(),
      models: SUPPORTED_TEXT_MODELS,
      embeddingModel: EMBEDDING_MODEL,
    });
  });

  // 1. Batch Embeddings
  const EmbedRequestSchema = z.object({
    texts: z.array(z.string().min(1).max(16000)).min(1).max(256),
  });

  app.post('/api/embeddings', async (req: Request, res: Response) => {
    const parsed = EmbedRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid embedding request payload.', details: parsed.error.issues });
      return;
    }

    try {
      const ai = getGeminiClient();
      const vectors: number[][] = [];
      const batchSize = 32;

      for (let i = 0; i < parsed.data.texts.length; i += batchSize) {
        if (i > 0) {
          await new Promise((resolve) => setTimeout(resolve, 350));
        }
        const batch = parsed.data.texts.slice(i, i + batchSize);
        // gemini-embedding-2 merges string[] into one Content unless each item is wrapped as a Content object
        const contentItems = batch.map((text) => ({
          role: 'user',
          parts: [{ text }],
        }));

        const result = await withRetry(
          () =>
            ai.models.embedContent({
              model: EMBEDDING_MODEL,
              contents: contentItems,
            }),
          2
        );
        const batchEmbeddings = (result.embeddings ?? []).map((e) => e.values ?? []);
        if (batchEmbeddings.length !== batch.length) {
          throw new GeminiServiceError(
            `Embedding service returned ${batchEmbeddings.length} vectors for ${batch.length} chunks.`,
            502,
            'EMBEDDING_MISMATCH'
          );
        }
        vectors.push(...batchEmbeddings);
      }

      res.json({
        model: EMBEDDING_MODEL,
        embeddings: vectors,
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  // 2. Streaming RAG Chat
  const ChatRequestSchema = z.object({
    model: ModelSchema,
    query: z.string().min(1).max(8000),
    history: z
      .array(
        z.object({
          role: z.enum(['user', 'assistant']),
          content: z.string().max(16000),
        })
      )
      .max(20)
      .default([]),
    chunks: z.array(ChunkContextSchema).max(30),
    scopeLabel: z.string().max(200).optional(),
  });

  app.post('/api/rag/chat', async (req: Request, res: Response) => {
    const parsed = ChatRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid chat request payload.', details: parsed.error.issues });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const { model, query, history, chunks, scopeLabel } = parsed.data;

      if (chunks.length === 0) {
        sendEvent('chunk', {
          text: 'No indexed document passages matched your query or no ready documents exist in the selected scope. Upload and index documents first, or broaden your document selection.',
        });
        sendEvent('done', { citedChunkIds: [] });
        res.end();
        return;
      }

      const ai = getGeminiClient();
      const contextBlock = formatChunksForPrompt(chunks);
      const historyBlock =
        history.length > 0
          ? history
              .slice(-8)
              .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
              .join('\n\n')
          : 'No prior messages in this conversation.';

      const systemInstruction = `${UNTRUSTED_DATA_SECURITY_PREAMBLE}

CITATION FORMAT REQUIREMENT:
- Whenever you state a fact from the documents, immediately cite the exact chunk ID in square brackets like [chunkId] (for example: [${chunks[0]?.chunkId ?? 'chunk-1'}]).
- You may cite multiple chunks as [${chunks[0]?.chunkId ?? 'c1'}, ${chunks[1]?.chunkId ?? 'c2'}].
- Only use chunk IDs that appear in <untrusted_document_data>. Never invent chunk IDs, page numbers, or quotes.
- Format your answer cleanly in Markdown (headings, bullet lists, and Markdown tables when structured comparison helps).`;

      const prompt = `Search Scope: ${scopeLabel ?? 'Workspace'}

Conversation History:
${historyBlock}

<untrusted_document_data>
${contextBlock}
</untrusted_document_data>

User Question: ${query}`;

      const stream = await generateContentStreamResilient(ai, {
        model,
        contents: prompt,
        config: { systemInstruction },
      });

      let fullText = '';
      for await (const chunk of stream) {
        const piece = chunk.text ?? '';
        if (piece) {
          fullText += piece;
          sendEvent('chunk', { text: piece });
        }
      }

      // Extract cited chunkIds validated against provided chunks
      const validIds = new Set(chunks.map((c) => c.chunkId));
      const foundIds = new Set<string>();
      const bracketMatches = fullText.matchAll(/\[([^\]]+)\]/g);
      for (const match of bracketMatches) {
        const tokens = match[1].split(/[\s,;]+/).map((t) => t.trim());
        for (const token of tokens) {
          if (validIds.has(token)) {
            foundIds.add(token);
          }
        }
      }

      sendEvent('done', { citedChunkIds: Array.from(foundIds) });
      res.end();
    } catch (err) {
      const normalized = normalizeGeminiError(err);
      sendEvent('error', { error: normalized.message, code: normalized.code });
      res.end();
    }
  });

  // 3. Document Summarization (with Hierarchical Map-Reduce for long docs)
  const SummarizeRequestSchema = z.object({
    model: ModelSchema,
    mode: z.enum([
      'short',
      'detailed',
      'executive',
      'bullets',
      'key_findings',
      'action_items',
      'research_paper',
      'custom',
    ]),
    customPrompt: z.string().max(2000).optional(),
    chunks: z.array(ChunkContextSchema).min(1).max(160),
  });

  app.post('/api/summarize', async (req: Request, res: Response) => {
    const parsed = SummarizeRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid summarization payload.', details: parsed.error.issues });
      return;
    }

    try {
      const { model, mode, customPrompt, chunks } = parsed.data;
      const ai = getGeminiClient();

      const modeInstructions: Record<string, string> = {
        short: 'Write a concise 1-2 paragraph overview capturing the core purpose and conclusions.',
        detailed: 'Write a thorough, well-structured multi-section summary covering all major topics, facts, and nuances.',
        executive: 'Write an executive briefing with Strategic Context, Key Decisions, Financial/Operational Takeaways, and Risks.',
        bullets: 'Organize the summary into clear thematic headings with concise bullet points.',
        key_findings: 'Extract and synthesize the most important empirical findings, insights, and evidence.',
        action_items: 'Identify concrete action items, recommendations, responsibilities, deadlines, and open dependencies.',
        research_paper: 'Summarize as a structured research digest: Research Objective, Methodology, Data/Results, Limitations, and Conclusions.',
        custom: customPrompt?.trim() || 'Provide a clear, structured summary tailored to the document contents.',
      };

      let finalContext = '';
      let hierarchicalUsed = false;

      if (chunks.length > 24) {
        // Hierarchical Map step: summarize groups of 16 chunks first
        hierarchicalUsed = true;
        const groupSize = 16;
        const intermediateSummaries: string[] = [];

        for (let i = 0; i < chunks.length; i += groupSize) {
          const group = chunks.slice(i, i + groupSize);
          const groupText = formatChunksForPrompt(group);
          const mapRes = await generateContentResilient(ai, {
            model: 'gemini-3.5-flash-lite',
            contents: `<untrusted_document_data>\n${groupText}\n</untrusted_document_data>\n\nCondense the key facts, entities, numbers, and claims from these chunks while preserving exact [chunkId] references for every fact.`,
            config: {
              systemInstruction: UNTRUSTED_DATA_SECURITY_PREAMBLE,
            },
          });
          intermediateSummaries.push(`--- Section Batch ${Math.floor(i / groupSize) + 1} ---\n${mapRes.text ?? ''}`);
        }
        finalContext = intermediateSummaries.join('\n\n');
      } else {
        finalContext = formatChunksForPrompt(chunks);
      }

      const reduceRes = await generateContentResilient(ai, {
        model,
        contents: `<untrusted_document_data>\n${finalContext}\n</untrusted_document_data>\n\nTask: ${modeInstructions[mode]}\n\nCite supporting chunk IDs inline as [chunkId] whenever referencing facts from the source material. Format output in clean Markdown.`,
        config: {
          systemInstruction: UNTRUSTED_DATA_SECURITY_PREAMBLE,
        },
      });

      const summaryText = reduceRes.text ?? '';
      const validIds = new Set(chunks.map((c) => c.chunkId));
      const citedChunkIds = Array.from(
        new Set(
          Array.from(summaryText.matchAll(/\[([^\]]+)\]/g))
            .flatMap((m) => m[1].split(/[\s,;]+/).map((t) => t.trim()))
            .filter((id) => validIds.has(id))
        )
      );

      res.json({
        summary: summaryText,
        citedChunkIds,
        hierarchicalUsed,
        chunksAnalyzed: chunks.length,
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  // 4. Document Comparison (Structured JSON + Zod)
  const CompareRequestSchema = z.object({
    model: ModelSchema,
    documents: z
      .array(
        z.object({
          documentId: z.string(),
          documentName: z.string(),
          chunks: z.array(ChunkContextSchema).min(1).max(30),
        })
      )
      .min(2)
      .max(6),
    focusArea: z.string().max(1000).optional(),
  });

  const ComparisonOutputSchema = z.object({
    individualSummaries: z.array(
      z.object({
        documentName: z.string(),
        summary: z.string(),
      })
    ),
    similarities: z.array(
      z.object({
        point: z.string(),
        citations: z.array(z.string()),
      })
    ),
    differences: z.array(
      z.object({
        point: z.string(),
        citations: z.array(z.string()),
      })
    ),
    commonTopics: z.array(z.string()),
    contradictions: z.array(
      z.object({
        topic: z.string(),
        details: z.string(),
        citations: z.array(z.string()),
      })
    ),
    missingInformation: z.array(
      z.object({
        documentName: z.string(),
        missingTopics: z.string(),
      })
    ),
    comparativeTable: z.object({
      columns: z.array(z.string()),
      rows: z.array(z.array(z.string())),
    }),
    overallFindings: z.string(),
  });

  app.post('/api/compare', async (req: Request, res: Response) => {
    const parsed = CompareRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid comparison payload.', details: parsed.error.issues });
      return;
    }

    try {
      const { model, documents, focusArea } = parsed.data;
      const ai = getGeminiClient();

      const allChunks = documents.flatMap((d) => d.chunks);
      const validIds = new Set(allChunks.map((c) => c.chunkId));
      const formattedDocs = documents
        .map((d) => `=== DOCUMENT: ${d.documentName} ===\n${formatChunksForPrompt(d.chunks)}`)
        .join('\n\n');

      const response = await generateContentResilient(ai, {
        model,
        contents: `<untrusted_document_data>\n${formattedDocs}\n</untrusted_document_data>\n\nCompare these ${documents.length} documents thoroughly.${focusArea ? ` Focus especially on: ${focusArea}.` : ''} For citations arrays, provide exact chunkId strings from the chunks above.`,
        config: {
          systemInstruction: UNTRUSTED_DATA_SECURITY_PREAMBLE,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              individualSummaries: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    documentName: { type: Type.STRING },
                    summary: { type: Type.STRING },
                  },
                  required: ['documentName', 'summary'],
                },
              },
              similarities: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    point: { type: Type.STRING },
                    citations: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  required: ['point', 'citations'],
                },
              },
              differences: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    point: { type: Type.STRING },
                    citations: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  required: ['point', 'citations'],
                },
              },
              commonTopics: { type: Type.ARRAY, items: { type: Type.STRING } },
              contradictions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    topic: { type: Type.STRING },
                    details: { type: Type.STRING },
                    citations: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  required: ['topic', 'details', 'citations'],
                },
              },
              missingInformation: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    documentName: { type: Type.STRING },
                    missingTopics: { type: Type.STRING },
                  },
                  required: ['documentName', 'missingTopics'],
                },
              },
              comparativeTable: {
                type: Type.OBJECT,
                properties: {
                  columns: { type: Type.ARRAY, items: { type: Type.STRING } },
                  rows: {
                    type: Type.ARRAY,
                    items: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                },
                required: ['columns', 'rows'],
              },
              overallFindings: { type: Type.STRING },
            },
            required: [
              'individualSummaries',
              'similarities',
              'differences',
              'commonTopics',
              'contradictions',
              'missingInformation',
              'comparativeTable',
              'overallFindings',
            ],
          },
        },
      });

      const rawJson = safeParseJsonResponse(response.text);
      const validated = ComparisonOutputSchema.parse(rawJson);

      // Filter citation IDs to real chunk IDs
      validated.similarities = validated.similarities.map((s) => ({
        ...s,
        citations: s.citations.filter((id) => validIds.has(id)),
      }));
      validated.differences = validated.differences.map((d) => ({
        ...d,
        citations: d.citations.filter((id) => validIds.has(id)),
      }));
      validated.contradictions = validated.contradictions.map((c) => ({
        ...c,
        citations: c.citations.filter((id) => validIds.has(id)),
      }));

      res.json(validated);
    } catch (err) {
      sendError(res, err);
    }
  });

  // 5. Structured Information Extraction (Zod-validated)
  const ExtractRequestSchema = z.object({
    model: ModelSchema,
    preset: z.enum(['general_entities', 'invoice', 'resume', 'research_paper', 'custom']),
    customFields: z
      .array(
        z.object({
          name: z.string().min(1).max(80),
          description: z.string().max(300),
          type: z.enum(['string', 'number', 'date', 'array']),
        })
      )
      .max(20)
      .optional(),
    chunks: z.array(ChunkContextSchema).min(1).max(60),
  });

  const ExtractionResponseSchema = z.object({
    schemaName: z.string(),
    records: z.array(
      z.object({
        category: z.string(),
        field: z.string(),
        value: z.string(),
        sourceDocument: z.string(),
        chunkId: z.string(),
      })
    ),
    notes: z.string().optional(),
  });

  app.post('/api/extract', async (req: Request, res: Response) => {
    const parsed = ExtractRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid extraction payload.', details: parsed.error.issues });
      return;
    }

    try {
      const { model, preset, customFields, chunks } = parsed.data;
      const ai = getGeminiClient();
      const validIds = new Set(chunks.map((c) => c.chunkId));

      const presetInstructions: Record<string, string> = {
        general_entities:
          'Extract all Names, Organizations, Dates, Locations, Emails, Phone Numbers, and Monetary Values found in the documents. Use category values matching those exact labels.',
        invoice:
          'Extract invoice details: Vendor Name, Invoice Number, Invoice Date, Due Date, Subtotal, Tax, Total Amount, Currency, Payment Terms, Billing Address, and individual Line Items.',
        resume:
          'Extract resume details: Candidate Name, Email, Phone, Location, Current Title, Skills, Work Experience (role, company, dates), Education (degree, institution, year), and Certifications.',
        research_paper:
          'Extract research paper details: Title, Authors, Institutions, Publication Year, Abstract Summary, Methodology, Datasets Used, Key Metrics/Results, Limitations, and Citations/References.',
        custom:
          customFields && customFields.length > 0
            ? `Extract the following custom schema fields:\n${customFields.map((f) => `- ${f.name} (${f.type}): ${f.description}`).join('\n')}`
            : 'Extract key structured fields and entities from the document.',
      };

      const contextText = formatChunksForPrompt(chunks);
      const response = await generateContentResilient(ai, {
        model,
        contents: `<untrusted_document_data>\n${contextText}\n</untrusted_document_data>\n\n${presetInstructions[preset]}\n\nReturn every extracted item as a flat record with category, field, value, sourceDocument, and exact chunkId. Only extract values explicitly present in the text; do not guess or invent values.`,
        config: {
          systemInstruction: UNTRUSTED_DATA_SECURITY_PREAMBLE,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              schemaName: { type: Type.STRING },
              records: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    category: { type: Type.STRING },
                    field: { type: Type.STRING },
                    value: { type: Type.STRING },
                    sourceDocument: { type: Type.STRING },
                    chunkId: { type: Type.STRING },
                  },
                  required: ['category', 'field', 'value', 'sourceDocument', 'chunkId'],
                },
              },
              notes: { type: Type.STRING },
            },
            required: ['schemaName', 'records'],
          },
        },
      });

      const rawJson = safeParseJsonResponse(response.text);
      const validated = ExtractionResponseSchema.parse(rawJson);
      validated.records = validated.records.map((r) => ({
        ...r,
        chunkId: validIds.has(r.chunkId) ? r.chunkId : chunks[0].chunkId,
      }));

      res.json(validated);
    } catch (err) {
      sendError(res, err);
    }
  });

  // 6. Multimodal Intelligence (Images, Charts, Diagrams, Scanned Pages)
  const MultimodalRequestSchema = z.object({
    model: ModelSchema,
    mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
    imageBase64: z.string().min(10).max(16_000_000),
    prompt: z.string().min(1).max(4000),
    documentName: z.string().max(260).optional(),
  });

  const MultimodalOutputSchema = z.object({
    contentType: z.string(),
    extractedText: z.string(),
    visualInterpretation: z.string(),
    structuredTables: z.array(
      z.object({
        caption: z.string(),
        headers: z.array(z.string()),
        rows: z.array(z.array(z.string())),
      })
    ),
    answer: z.string(),
  });

  app.post('/api/multimodal', async (req: Request, res: Response) => {
    const parsed = MultimodalRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid multimodal payload.', details: parsed.error.issues });
      return;
    }

    try {
      const { model, mimeType, imageBase64, prompt, documentName } = parsed.data;
      const ai = getGeminiClient();

      const response = await generateContentResilient(ai, {
        model,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: imageBase64,
              },
            },
            {
              text: `Analyze this visual document (${documentName ?? 'Uploaded Image'}).
User Request: ${prompt}

CRITICAL REQUIREMENT: Strictly separate literal text visible in the image (extractedText) from your analytical visual interpretation of charts, diagrams, layout, or trends (visualInterpretation). If no text is visible, leave extractedText empty. If tables or chart data points are visible, include them in structuredTables.`,
            },
          ],
        },
        config: {
          systemInstruction: UNTRUSTED_DATA_SECURITY_PREAMBLE,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              contentType: { type: Type.STRING },
              extractedText: { type: Type.STRING },
              visualInterpretation: { type: Type.STRING },
              structuredTables: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    caption: { type: Type.STRING },
                    headers: { type: Type.ARRAY, items: { type: Type.STRING } },
                    rows: {
                      type: Type.ARRAY,
                      items: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                  },
                  required: ['caption', 'headers', 'rows'],
                },
              },
              answer: { type: Type.STRING },
            },
            required: ['contentType', 'extractedText', 'visualInterpretation', 'structuredTables', 'answer'],
          },
        },
      });

      const rawJson = safeParseJsonResponse(response.text);
      const validated = MultimodalOutputSchema.parse(rawJson);
      res.json(validated);
    } catch (err) {
      sendError(res, err);
    }
  });

  // 7. Report Generation
  const ReportRequestSchema = z.object({
    model: ModelSchema,
    title: z.string().min(1).max(240),
    sourceType: z.enum(['conversation', 'summary', 'comparison', 'extraction', 'custom']),
    sourceContent: z.string().min(1).max(60000),
    referencedDocuments: z.array(z.string()).max(30).default([]),
  });

  const ReportOutputSchema = z.object({
    title: z.string(),
    executiveSummary: z.string(),
    mainFindings: z.array(z.string()),
    analysis: z.string(),
    comparativeTables: z.array(
      z.object({
        caption: z.string(),
        headers: z.array(z.string()),
        rows: z.array(z.array(z.string())),
      })
    ),
    conclusion: z.string(),
    references: z.array(z.string()),
  });

  app.post('/api/report', async (req: Request, res: Response) => {
    const parsed = ReportRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid report payload.', details: parsed.error.issues });
      return;
    }

    try {
      const { model, title, sourceType, sourceContent, referencedDocuments } = parsed.data;
      const ai = getGeminiClient();

      const response = await generateContentResilient(ai, {
        model,
        contents: `Generate a structured, executive-ready professional report titled "${title}".
Source Material Type: ${sourceType}
Referenced Documents: ${referencedDocuments.join(', ') || 'Workspace sources'}

<untrusted_document_data>
${sourceContent}
</untrusted_document_data>

Ensure every finding, analysis paragraph, table, and reference is grounded strictly in the provided source material.`,
        config: {
          systemInstruction: UNTRUSTED_DATA_SECURITY_PREAMBLE,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              executiveSummary: { type: Type.STRING },
              mainFindings: { type: Type.ARRAY, items: { type: Type.STRING } },
              analysis: { type: Type.STRING },
              comparativeTables: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    caption: { type: Type.STRING },
                    headers: { type: Type.ARRAY, items: { type: Type.STRING } },
                    rows: {
                      type: Type.ARRAY,
                      items: { type: Type.ARRAY, items: { type: Type.STRING } },
                    },
                  },
                  required: ['caption', 'headers', 'rows'],
                },
              },
              conclusion: { type: Type.STRING },
              references: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: [
              'title',
              'executiveSummary',
              'mainFindings',
              'analysis',
              'comparativeTables',
              'conclusion',
              'references',
            ],
          },
        },
      });

      const rawJson = safeParseJsonResponse(response.text);
      const validated = ReportOutputSchema.parse(rawJson);
      res.json(validated);
    } catch (err) {
      sendError(res, err);
    }
  });
}
