# Anomaly Insight Explainer
**Category:** Data Science  
**Stack:** TypeScript • Python  

Generates concise, human‑readable explanations for anomalies detected in time‑series or tabular data. By coupling statistical detection with large‑language‑model (LLM) prompting, the library turns raw anomaly scores into actionable insights.

---  

## Overview
Anomaly Insight Explainer bridges the gap between *what* went wrong and *why* it happened.  

- **Detect → Explain:** Plug‑in any anomaly detector (e.g., Prophet, Isolation Forest, custom TS model).  
- **Multilingual:** Core logic lives in Python; TypeScript bindings let you call it directly from Node.js or front‑end apps.  
- **LLM‑powered:** Uses OpenAI / Anthropic APIs (or any OpenAI‑compatible endpoint) to turn feature‑level contributions into natural language.  
- **Extensible:** Add custom templates, domain vocabularies, or on‑prem LLM back‑ends without touching the core code.

---  

## Theory / Architecture
```mermaid
graph TD
    A[Raw Data] --> B[Anomaly Detector]
    B --> C[Anomaly Scores & Feature Contributions]
    C --> D[Insight Engine (Python)]
    D --> E[LLM Prompt Builder]
    E --> F[LLM Provider (OpenAI/Anthropic/...)]
    F --> G[Generated Explanation]
    G --> H[API / TS Wrapper]
    H --> I[Consumer (Python/TS)]
```

1. **Anomaly Detector** – Any model that outputs a binary/score flag and, optionally, per‑feature contribution (e.g., SHAP values).  
2. **Insight Engine** – Normalises contributions, selects the top‑k drivers, and formats a prompt. Implemented in Python for easy integration with scientific libraries.  
3. **LLM Prompt Builder** – Turns structured data into a few‑shot prompt that encourages concise, domain‑aware explanations.  
4. **LLM Provider** – Abstract interface (`BaseLLM`) that can be swapped (OpenAI, Anthropic, local Llama, etc.).  
5. **TS Wrapper** – Thin `node` module that spawns a Python subprocess or calls a FastAPI endpoint, exposing a single `explainAnomaly` function.

---  

## Quickstart  

### Prerequisites
- Python ≥ 3.9  
- Node ≥ 18 (for TypeScript usage)  
- An OpenAI/Anthropic API key (or compatible endpoint)

### Installation  

#### Python
```bash
pip install anomaly-insight-explainer
```

#### TypeScript (npm)
```bash
npm install anomaly-insight-explainer
# optional: install peer deps for python bridge
pip install anomaly-insight-explainer
```

### Example – Python  

```python
from anomaly_insight_explainer import InsightEngine, OpenAIProvider
import numpy as np

# 1️⃣ Simulated data & detector output
values = np.random.randn(100)
anomaly_score = 0.92                     # > threshold → anomaly
feature_contributions = {
    "temperature": 0.45,
    "pressure": -0.30,
    "humidity": 0.15,
}

# 2️⃣ Initialise engine
llm = OpenAIProvider(api_key="sk-...", model="gpt-4o-mini")
engine = InsightEngine(llm=llm, top_k=3)

# 3️⃣ Generate explanation
explanation = engine.explain(
    score=anomaly_score,
    contributions=feature_contributions,
    context="Industrial sensor reading at 14:32 UTC"
)

print(explanation)
```

**Sample output**

```
At 14:32 UTC the system recorded an unusually high temperature, which contributed 45% to the anomaly score. 
A moderate drop in pressure offset the effect by 30%, while humidity played a minor role (15%). 
Overall, the temperature spike is the primary driver of the detected anomaly.
```

### Example – TypeScript  

```ts
import { explainAnomaly } from "anomaly-insight-explainer";

async function main() {
  const explanation = await explainAnomaly({
    score: 0.87,
    contributions: {
      temperature: 0.52,
      pressure: -0.22,
      vibration: 0.10,
    },
    context: "Wind turbine sensor reading at 03:15 GMT",
    llm: {
      provider: "openai",
      apiKey: process.env.OPENAI_API_KEY!,
      model: "gpt-4o-mini",
    },
    topK: 3,
  });

  console.log(explanation);
}

main().catch(console.error);
```

---  

## Complexity Analysis  

| Component                | Time Complexity                              | Space Complexity                         |
|--------------------------|----------------------------------------------|------------------------------------------|
| **Anomaly detection**    | Depends on detector