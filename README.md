# 📂 Miscellaneous Work & Projects

> Personal engineering workspace containing modular projects across **Data Science**, **Full-Stack Web Development**, **Machine Learning prototypes**, and **Backend tools**.

---

## 🗂️ Project Directory

All projects are organized in individual self-contained folders inside [`projects/`](./projects/):

| Project | Category | Tech / Stack | Description |
| :--- | :--- | :--- | :--- |
| [**Anomaly Insight Recommendation Engine**](./projects/anomaly-insight-ml-recommender/) | `Data Science` | TypeScript / Node.js | Suggests corrective actions for detected anomalies using Bayesian inference. |
| [**Anomaly Insight ML Pipeline**](./projects/anomaly-insight-ml-pipeline/) | `Data Science` | TypeScript / Node.js | End‑to‑end pipeline orchestrating data ingestion, preprocessing, and model serving. |
| [**Anomaly Insight ML Orchestrator**](./projects/anomaly-insight-ml-orchestrator/) | `Data Science` | Node.js / TypeScript | Coordinates ML services, adds Bayesian inference and pipeline orchestration. |
| [**Anomaly Insight ML Service**](./projects/anomaly-insight-ml-service/) | `Data Science` | TypeScript / Node.js / TensorFlow.js | ML microservice for real‑time anomaly detection using Kalman filter and DBSCAN. |
| [**Realtime Anomaly Insight Service**](./projects/anomaly-insight-realtime/) | `Data Science` | Node.js / TypeScript / WebSocket | Live streaming anomaly detection with Kalman filter. |
| [**Anomaly Insight Recommendation Engine**](./projects/anomaly-insight-recommender/) | `Data Science` | TypeScript / Node.js | Suggests remediation actions for detected anomalies. |
| [**Anomaly Insight Orchestrator**](./projects/anomaly-insight-orchestrator/) | `Data Science` | TypeScript / Node.js | Coordinates alerts, analytics, and dashboards via unified API. |
| [**Anomaly Insight Alerting Service**](./projects/anomaly-insight-alerting/) | `Data Science` | TypeScript / Node.js | Real‑time alerts from anomaly scores with configurable rules. |
| [**Anomaly Insight Dashboard API**](./projects/anomaly-insight-dashboard/) | `Full-Stack` | TypeScript / Node.js | Unified API for analytics, training, and explanations. |
| [**Anomaly Insight Analytics Service**](./projects/anomaly-insight-analytics/) | `Data Science` | TypeScript / Node.js / Python | Aggregates model outputs, runs PCA & Bayesian scoring, exposes REST API. |
| [**Anomaly Insight Model Trainer**](./projects/anomaly-insight-model-trainer/) | `Data Science` | Python / Scikit-learn | Train and evaluate anomaly detection models using Kalman filtering and clustering. |
| [**Anomaly Insight Real‑Time Gateway**](./projects/anomaly-insight-realtime-gateway/) | `Full‑Stack` | Node.js / TypeScript / WebSocket | Stream live anomaly scores via authenticated, rate‑limited WebSocket endpoints. |
| [**Anomaly Insight End-to-End Pipeline**](./projects/anomaly-insight-pipeline/) | `Data Science` | TypeScript / Node.js / Python | Orchestrates smoothing, clustering, forecasting, and alerts for anomaly data. |
| [**Anomaly Insight Explainer**](./projects/anomaly-insight-explainer/) | `Data Science` | TypeScript / Python | Generates natural language explanations for detected anomalies. |
| [**Anomaly Insight Scheduler**](./projects/anomaly-insight-scheduler/) | `Full-Stack` | TypeScript / Node.js / Redis | Schedules, caches, and rate‑limits insight pipelines for batch and real‑time runs. |
| [**Anomaly Insight Aggregator**](./projects/anomaly-insight-aggregator/) | `Data Science` | TypeScript / Python | Aggregates, clusters, and prioritizes anomalies across services. |
| [**Anomaly Alert Orchestrator**](./projects/anomaly-alert-orchestrator/) | `Full-Stack` | TypeScript / Node.js | Routes forecasts and detections to user-defined alerts with rate limiting and JWT auth. |
| [**Anomaly Forecasting Engine**](./projects/anomaly-forecasting-engine/) | `Data Science` | Python / FastAPI | Predict future anomalies using Kalman filter and Bayesian inference. |
| [**Unified Anomaly Dashboard**](./projects/unified-anomaly-dashboard/) | `Data Science` | TypeScript / React / Node | Real‑time dashboard visualizing and clustering anomalies across streams. |
| [**Real‑Time Anomaly Detection Service**](./projects/real-time-anomaly-service/) | `Data Science` | TypeScript / Node.js | Streaming anomaly detection with Kalman filter and clustering. |
| [**Advanced Engineering Project**](./projects/engineering-toolkit/) | `Data Science` | JavaScript | Production-grade modular engineering module. |
| [**Anomaly Correlation Unified API**](./projects/anomaly-correlation-unifier/) | `Data Science` | Python / FastAPI | Unified endpoint aggregating scheduling, graph, and root‑cause results. |
| [**Anomaly Correlation Knowledge Graph Service**](./projects/anomaly-correlation-knowledge-graph/) | `Data Science` | Python / FastAPI | Constructs a knowledge graph linking anomalies, root causes, and explanations for interactive queries. |
| [**Anomaly Correlation Root-Cause Service**](./projects/anomaly-correlation-root-cause-service/) | `Data Science` | Python / FastAPI | Infers root causes of correlated anomalies using Bayesian networks. |
| [**Anomaly Correlation Analytics Service**](./projects/anomaly-correlation-analytics-service/) | `Data Science` | Python / FastAPI | Aggregates and visualizes correlation metrics across multiple models. |
| [**Anomaly Correlation Model Training Service**](./projects/anomaly-correlation-model-training/) | `Data Science` | Python / FastAPI / PyTorch | Trains and version-controls anomaly detection models from pipeline data. |
| [**Anomaly Correlation Data Pipeline**](./projects/anomaly-correlation-data-pipeline/) | `Data Science` | Python / FastAPI / Pandas | ETL pipeline that enriches streams with Kalman smoothing and TF‑IDF features. |
| [**Anomaly Correlation Monitoring Service**](./projects/anomaly-correlation-monitoring-service/) | `Data Science` | Python / FastAPI / Pandas | Aggregates scores, smooths with Kalman, forecasts trends via STL and Bayesian inference. |
| [**Anomaly Correlation Ensemble API**](./projects/anomaly-correlation-ensemble-service/) | `Data Science` | Python / FastAPI | Ensemble inference combining Kalman filter and DBSCAN for robust anomaly detection. |
| [**Anomaly Correlation Monitoring Service**](./projects/anomaly-correlation-monitor/) | `Data Science` | Python / FastAPI | Real-time monitoring and drift detection for anomaly scores. |
| [**Anomaly Correlation Recommender**](./projects/anomaly-correlation-recommender/) | `Data Science` | Python / FastAPI / Neo4j | Suggests mitigation actions for anomalies using graph analysis and Bayesian inference. |
| [**Anomaly Correlation Gateway**](./projects/anomaly-correlation-gateway/) | `Full-Stack` | Node.js / TypeScript | Rate‑limited JWT API routing to explainer, aggregator, and dashboard services. |
| [**Anomaly Correlation Explainer**](./projects/anomaly-correlation-explainer/) | `Data Science` | Python / FastAPI | Explain anomalies with Bayesian inference and causal scores. |
| [**Anomaly Correlation Hub**](./projects/anomaly-correlation-hub/) | `Full-Stack` | Node.js / TypeScript / Redis | Unified API gateway with auth, rate limiting, and real‑time alerts. |
| [**Anomaly Correlation Ensemble Engine**](./projects/anomaly-correlation-ensemble/) | `Data Science` | Python / FastAPI | Unified API combining analytics, forecasting, and knowledge base. |
| [**Anomaly Correlation Graph API**](./projects/anomaly-correlation-graph-api/) | `Full-Stack` | Node.js / TypeScript / Express | Secure API for graph clustering and anomaly queries. |
| [**Graph Explorer for Anomaly Correlations**](./projects/anomaly-correlation-graph-explorer/) | `Data Science` | TypeScript / Node.js | Interactive service mapping anomaly relationships via graph clustering. |
| [**Anomaly Correlation Prediction Engine**](./projects/anomaly-correlation-prediction/) | `Data Science` | TypeScript / Node.js / TensorFlow.js | Real-time forecasting of anomaly scores using Kalman Filters. |
| [**Anomaly Correlation Insights Dashboard**](./projects/anomaly-correlation-insights/) | `Full-Stack` | TypeScript, React, Node.js, D3 | Interactive UI for visualizing, querying, and explaining anomaly correlations. |
| [**Anomaly Correlation Knowledge Base**](./projects/anomaly-correlation-knowledge-base/) | `Data Science` | Node.js / TypeScript / GraphQL | Unified API for querying anomalies, explanations, and visualizations across services. |
| [**Concept Drift Monitoring Service**](./projects/anomaly-correlation-drift-monitor/) | `Data Science` | Node.js / TypeScript | Detects and alerts on model drift using KL divergence and incremental PCA. |
| [**Anomaly Correlation Visualization**](./projects/anomaly-correlation-visualization/) | `Data Science` | TypeScript / D3.js | Interactive visual analytics for anomaly correlation insights. |
| [**Anomaly Correlation Evaluation Service**](./projects/anomaly-correlation-evaluation/) | `Data Science` | Node.js / TypeScript / Python | Evaluates trained models and serves performance metrics. |
| [**Anomaly Correlation Model Trainer**](./projects/anomaly-correlation-model-trainer/) | `Data Science` | TypeScript/Node.js/Python | Automated training pipeline for Kalman filter and Bayesian models. |
| [**Anomaly Correlation Data Ingestion Service**](./projects/anomaly-correlation-ingestion/) | `Data Science` | TypeScript / Node.js | Stream, clean, and enrich sensor streams for downstream anomaly services. |
| [**Anomaly Correlation Explainability Service**](./projects/anomaly-correlation-explainability-service/) | `Data Science` | Node.js / TypeScript / Python | Generates interpretable insights for anomaly correlation predictions. |
| [**Anomaly Correlation Prediction Service**](./projects/anomaly-correlation-prediction-service/) | `Data Science` | TypeScript / Python | Predict future anomaly scores using Kalman filter and Bayesian updating. |
| [**Anomaly Correlation Data Ingestion Service**](./projects/anomaly-correlation-data-ingestion/) | `Data Science` | Node.js / TypeScript | Ingests, preprocesses, and streams sensor data for anomaly detection. |
| [**Anomaly Correlation Analytics API**](./projects/anomaly-correlation-analytics-api/) | `Data Science` | TypeScript / Node.js | Provides aggregated anomaly insights via Bayesian inference and STL forecasts. |
| [**Anomaly Correlation Graph Analysis**](./projects/anomaly-correlation-graph-analysis/) | `Data Science` | TypeScript / Node.js | Detect and visualize anomaly clusters using graph traversal and community detection. |
| [**Anomaly Correlation MLOps Orchestrator**](./projects/anomaly-correlation-mlops/) | `Data Science` | TypeScript / Node.js | Automates model training, evaluation, and deployment pipelines for anomaly correlation. |
| [**Forecasting Engine**](./projects/anomaly-correlation-forecasting/) | `Data Science` | Node.js / TypeScript | Predict future anomalies using Kalman filter and STL. |
| [**Anomaly Correlation Alerting Service**](./projects/anomaly-correlation-alerts/) | `Full-Stack` | Node.js / TypeScript / Redis | Real-time alerts for correlated anomalies via WebSocket and email. |
| [**Anomaly Correlation ML Pipeline**](./projects/anomaly-correlation-ml-pipeline/) | `Data Science` | TypeScript / Node.js | End‑to‑end pipeline linking aggregation, forecasting, and API with model training and evaluation. |
| [**Anomaly Correlation Analytics Engine**](./projects/anomaly-correlation-analytics-engine/) | `Data Science` | TypeScript / Node.js / Python | Aggregates alerts, runs ML pipelines, and serves insights via API. |
| [**Anomaly Correlation Alerting Service**](./projects/anomaly-correlation-alerting-service/) | `Data Science` | Node.js / TypeScript / ML | Real‑time alerts from anomaly predictions with throttling and auth. |
| [**Anomaly Correlation Predictive Engine**](./projects/anomaly-correlation-predictor/) | `Data Science` | TypeScript / Node.js / TensorFlow.js | Predict future anomalies using Kalman filter and Bayesian inference. |
| [**Real‑Time Anomaly Correlation Dashboard**](./projects/anomaly-correlation-realtime-dashboard/) | `Full‑Stack` | Node.js / React / WebSocket | Live UI visualizing anomaly scores and alerts. |
| [**Anomaly Correlation Analytics Service**](./projects/anomaly-correlation-analytics/) | `Data Science` | Node.js / TypeScript / Python | Aggregates, scores, and visualizes anomaly insights. |
| [**Anomaly Correlation Alerting Service**](./projects/anomaly-correlation-alerting/) | `Data Science` | Node.js / TypeScript / WebSocket | Real‑time alerts for correlated anomalies across streams. |
| [**Anomaly Correlation Insight Engine**](./projects/anomaly-correlation-insight-engine/) | `Data Science` | TypeScript / Node.js / TensorFlow.js | Aggregates forecasts, alerts, and visualizations into actionable insights. |
| [**Anomaly Correlation Forecasting Service**](./projects/anomaly-correlation-forecasting-service/) | `Data Science` | TypeScript / Node.js / TensorFlow.js | Provides future anomaly forecasts using STL and Kalman filters. |
| [**Anomaly Correlation Alert Service**](./projects/anomaly-correlation-alert-service/) | `Data Science` | Node.js / TypeScript | Real‑time alerting with Bayesian scoring and WebSocket notifications. |
| [**Anomaly Correlation ML Service**](./projects/anomaly-correlation-ml-service/) | `Data Science` | Node.js / Python | ML microservice for real‑time anomaly detection and correlation. |
| [**Anomaly Correlation API Gateway**](./projects/anomaly-correlation-api-gateway/) | `Data Science` | Node.js / TypeScript | Unified REST gateway for dashboard, orchestrator, and explainability services. |
| [**Anomaly Correlation Explainability Service**](./projects/anomaly-correlation-explainability/) | `Data Science` | Node.js / TypeScript | Generates interpretable explanations for detected anomalies. |
| [**Anomaly Correlation Aggregator**](./projects/anomaly-correlation-aggregator/) | `Data Science` | Node.js, TypeScript, TensorFlow.js | Aggregates multi‑sensor anomalies using Kalman filter and DBSCAN. |
| [**Anomaly Correlation Evaluation Service**](./projects/anomaly-correlation-evaluator/) | `Data Science` | TypeScript / Node.js | Computes cross‑validated metrics and visual reports for anomaly detection pipelines. |
| [**Anomaly Correlation Forecast Scheduler**](./projects/anomaly-correlation-scheduler/) | `Data Science` | TypeScript / Node.js | Orchestrates timed forecasts with rate limits and auth. |
| [**Anomaly Correlation Forecast Service**](./projects/anomaly-correlation-forecast/) | `Data Science` | Node.js / TypeScript / Python | Generates forecasts and confidence intervals for anomaly scores. |
| [**Anomaly Correlation API**](./projects/anomaly-correlation-api/) | `Data Science` | TypeScript / Node.js | REST API unifying dashboard, notifier, and analytics. |
| [**Anomaly Correlation Dashboard**](./projects/anomaly-correlation-dashboard/) | `Full-Stack` | Node.js/React/TS | Web UI aggregating anomaly streams with live alerts. |
| [**Anomaly Correlation Notifier**](./projects/anomaly-correlation-notifier/) | `Data Science` | Node.js / TypeScript | Real-time alerts for correlated anomalies via WebSocket and email. |
| [**Anomaly Correlation Orchestrator**](./projects/anomaly-correlation-orchestrator/) | `Full-Stack / Backend` | Node.js / TypeScript | Orchestrates cross‑project anomaly analysis with async queues and caching. |
| [**Anomaly Correlation Visualizer**](./projects/anomaly-correlation-visualizer/) | `Data Science` | Node.js / TypeScript / D3 | Interactive UI to explore multi‑sensor anomaly correlations. |
| [**Anomaly Correlation Engine**](./projects/anomaly-correlation-engine/) | `Data Science` | TypeScript / Node.js / PostgreSQL | Detects correlated anomalies across multiple streams in real time. |
| [**Anomaly Insights Aggregator**](./projects/anomaly-insights-aggregator/) | `Data Science` | TypeScript / Node.js | Aggregates multi-source anomaly data, applies PCA, clustering, and Bayesian scoring for unified insights. |
| [**Anomaly Incident Response Orchestrator**](./projects/anomaly-incident-response/) | `Data Science` | Node.js / TypeScript | Automates ranking, enrichment, and notification of anomalies across services. |
| [**Anomaly Management Platform**](./projects/anomaly-management-platform/) | `Data Science` | Node.js / TypeScript | Unified API orchestrating detection, explainability, and real‑time alerts. |
| [**Real-Time Anomaly Dashboard**](./projects/anomaly-dashboard-realtime/) | `Full-Stack` | Node.js, TypeScript, WebSocket, Redis | Live UI streams anomaly scores with explainability. |
| [**Anomaly Explainability Orchestrator**](./projects/anomaly-explainability-orchestrator/) | `Data Science` | Node.js / TypeScript | Unified API merging detection, clustering, and Bayesian scoring. |
| [**Anomaly Explainability API**](./projects/anomaly-explainability-api/) | `Data Science` | Node.js / TypeScript | API delivering Bayesian explanation scores for detected anomalies. |
| [**Anomaly Explanation Service**](./projects/anomaly-explanation-service/) | `Data Science` | TypeScript / Node.js / ML | Generates root‑cause insights for detected anomalies. |
| [**Real‑Time Anomaly Alerting Service**](./projects/anomaly-detection-alerting/) | `Data Science` | Node.js / TypeScript / Python | Detects anomalies and sends alerts via API and WebSocket. |
| [**Real‑Time Anomaly Detection Pipeline**](./projects/anomaly-detection-pipeline/) | `Data Science` | TypeScript / Node.js | Streaming ETL that aggregates, filters, and visualizes anomalies in real time. |
| [**Real‑Time Anomaly Detection Dashboard**](./projects/anomaly-detection-dashboard/) | `Data Science` | TypeScript / Node.js / React | Unified UI for streaming anomaly detection and analytics. |
| [**Anomaly Detection Aggregator**](./projects/anomaly-detection-aggregator/) | `Data Science` | TypeScript / Node.js | Aggregates multi‑model anomalies via WebSocket, exposes unified API. |
| [**Anomaly Detection Orchestrator**](./projects/anomaly-detection-orchestrator/) | `Full-Stack` | Node.js / TypeScript / WebSocket | Unified API merging STL and Kalman filters with real‑time streaming. |
| [**STL Anomaly Detection Client SDK**](./projects/stl-anomaly-detection-client/) | `Backend Tools` | TypeScript / Node.js / Axios | A lightweight TypeScript client library to consume the STL Anomaly Detection Service API with validation, retry, and batch processing support. |
| [**STL Anomaly Detection Service API**](./projects/stl-anomaly-detection-service/) | `Full-Stack` | Node.js / Express / TypeScript | REST API that runs STL‑based time‑series anomaly detection and returns timestamps of outliers. |
| [**01. Time-Series Anomaly Detection**](./projects/01-time-series-anomaly-detection/) | `Data Science` | JavaScript / Stats | Moving-window STL trend decomposition with Z-score outlier detection for streaming metrics. |
| [**02. Async Functional Toolkit**](./projects/02-async-functional-toolkit/) | `Full-Stack / Utils` | JavaScript / Async | Resilient exponential retry backoff, debounce, throttle, and functional pipeline combinators. |

---

## 🛠️ Overview of Domains

- **📊 Data Science & Analytics**: Exploratory scripts, statistics algorithms, clustering, time-series forecasting, and data transformation tools.
- **🌐 Full-Stack & APIs**: REST endpoints, authentication middleware, database helpers, and reactive frontend state stores.
- **🤖 Machine Learning & AI**: Vector similarity search, tokenizers, regression models, and text processing utilities.
- **⚙️ Backend & Automation Primitives**: Queue workers, rate limiters, caching strategies, and concurrency primitives.

---

## 📄 License
MIT © Contributors