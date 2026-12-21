import express, { Request, Response, NextFunction } from 'express';
import bodyParser from 'body-parser';
import { TfIdf, BayesClassifier } from 'natural';
import { v4 as uuidv4 } from 'uuid';
import helmet from 'helmet';
import morgan from 'morgan';

// ---------------------------
// Types and Interfaces
// ---------------------------
interface AnomalyEvent {
  id?: string;
  timestamp: string; // ISO 8601
  source: string;
  message: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  metadata?: Record<string, unknown>;
}

interface LogEntry {
  timestamp: string; // ISO 8601
  source: string;
  message: string;
}

interface ExplanationResult {
  eventId: string;
  markdown: string;
  confidence: number; // 0..1
}

// ---------------------------
// Utility Functions
// ---------------------------
function isValidISODate(str: string): boolean {
  const d = new Date(str);
  return !isNaN(d.getTime()) && d.toISOString() === str;
}

function validateAnomalyEvent(event: any): event is AnomalyEvent {
  if (typeof event !== 'object' || event === null) return false;
  if (typeof event.timestamp !== 'string' || !isValidISODate(event.timestamp))
    return false;
  if (typeof event.source !== 'string' || event.source.trim() === '') return false;
  if (typeof event.message !== 'string' || event.message.trim() === '') return false;
  if (!['low', 'medium', 'high', 'critical'].includes(event.severity)) return false;
  return true;
}

// ---------------------------
// InsightExplainer Service
// ---------------------------
class InsightExplainer {
  private recentLogs: LogEntry[] = [];
  private tfidf: TfIdf;
  private classifier: BayesClassifier;
  private readonly LOG_RETENTION_MS = 1000 * 60 * 60; // 1 hour

  constructor() {
    this.tfidf = new TfIdf();
    this.classifier = new BayesClassifier();
    // Pre‑train classifier with generic categories (example)
    this.classifier.addDocument('disk space low', 'resource');
    this.classifier.addDocument('cpu usage high', 'resource');
    this.classifier.addDocument('network latency', 'network');
    this.classifier.addDocument('authentication failure', 'security');
    this.classifier.train();
  }

  /**
   * Add a new log entry to the sliding window.
   * @param log LogEntry
   */
  public addLog(log: LogEntry): void {
    if (
      typeof log.timestamp !== 'string' ||
      !isValidISODate(log.timestamp) ||
      typeof log.source !== 'string' ||
      typeof log.message !== 'string'
    ) {
      throw new Error('Invalid log entry');
    }
    this.recentLogs.push(log);
    this.pruneOldLogs();
  }

  /**
   * Remove logs older than LOG_RETENTION_MS.
   */
  private pruneOldLogs(): void {
    const cutoff = Date.now() - this.LOG_RETENTION_MS;
    this.recentLogs = this.recentLogs.filter(
      (log) => new Date(log.timestamp).getTime() >= cutoff
    );
  }

  /**
   * Process an anomaly event and return a markdown explanation.
   * @param event AnomalyEvent
   */
  public async explain(event: AnomalyEvent): Promise<ExplanationResult> {
    const eventId = event.id ?? uuidv4();

    // Build TF‑IDF model from recent logs + event message
    this.tfidf = new TfIdf(); // reset
    for (const log of this.recentLogs) {
      this.tfidf.addDocument(log.message);
    }
    this.tfidf.addDocument(event.message); // last doc is the anomaly

    // Compute top terms for the anomaly (last document)
    const termScores: { term: string; tfidf: number }[] = [];
    this.tfidf.listTerms(this.tfidf.documents.length - 1).forEach((item) => {
      termScores.push({ term: item.term, tfidf: item.tfidf });
    });
    termScores.sort((a, b) => b.tfidf - a.tfidf);
    const topTerms = termScores.slice(0, 5).map((t) => t.term);

    // Bayesian inference: classify each top term and aggregate probabilities
    // Using Naive Bayes classifier trained earlier.
    const categoryVotes: Record<string, number> = {};
    for (const term of topTerms) {
      const category = this.classifier.classify(term);
      categoryVotes[category] = (categoryVotes[category] ?? 0) + 1;
    }
    const sortedCategories = Object.entries(categoryVotes).sort(
      (a, b) => b[1] - a[1]
    );
    const primaryCategory = sortedCategories[0]?.[0] ?? 'unknown';
    const confidence = (sortedCategories[0]?.[1] ?? 0) / topTerms.length;

    // Craft markdown explanation
    const markdownLines: string[] = [];
    markdownLines.push(`# Anomaly Insight`);
    markdownLines.push(`**Event ID:** \`${eventId}\``);
    markdownLines.push(`**Timestamp:** ${event.timestamp}`);
    markdownLines.push(`**Source:** ${event.source}`);
    markdownLines.push(`**Severity:** ${event.severity}`);
    markdownLines.push('');
    markdownLines.push(`## Summary`);
    markdownLines.push(
      `The system detected an anomaly likely related to **${primaryCategory}**.`
    );
    markdownLines.push('');
    markdownLines.push(`## Key Terms`);
    markdownLines.push(
      topTerms.map((t) => `- \`${t}\``).join('\n')
    );
    markdownLines.push('');
    markdownLines.push(`## Confidence`);
    markdownLines.push(
      `Estimated confidence: **${(confidence * 100).toFixed(1)}%**`
    );
    markdownLines.push('');
    markdownLines.push(`---`);
    markdownLines.push(`*Generated by InsightExplainer service*`);

    const markdown = markdownLines.join('\n');

    return {
      eventId,
      markdown,
      confidence,
    };
  }
}

// ---------------------------
// Express API Setup
// ---------------------------
const app = express();
app.use(helmet());
app.use(morgan('combined'));
app.use(bodyParser.json({ limit: '1mb' }));

const explainer = new InsightExplainer();

// Example endpoint to ingest logs (could be called by log collector)
app.post(
  '/api/logs',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const log: LogEntry = req.body;
      explainer.addLog(log);
      res.status(202).json({ status: 'accepted' });
    } catch (err) {
      next(err);
    }
  }
);

// Main endpoint: receive anomaly event and return explanation
app.post(
  '/api/explain',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const payload = req.body;
      if (!validateAnomalyEvent(payload)) {
        res.status(400).json({ error: 'Invalid anomaly event payload' });
        return;
      }
      const result = await explainer.explain(payload);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
);

// Global error handler
app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  res.status(500).json({ error: err.message ?? 'Internal Server Error' });
});

// Start server if this module is executed directly
if (require.main === module) {
  const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
  app.listen(PORT, () => {
    console.log(`InsightExplainer service listening on port ${PORT}`);
  });
}

// Export for testing / external usage
export { InsightExplainer, AnomalyEvent, LogEntry, ExplanationResult, app };