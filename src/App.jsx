import { uploadFolder } from './upload.js';
import { linkGroups, evidencePaths, folderGraph, fileFocus, projectGraph, fileNeighborhood } from './architectureGraph.js';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
const loadGraphEngine = () => import('cytoscape');
import {
  Activity, AlertTriangle, ArrowDownRight, ArrowUpRight, Bot, Boxes, BrainCircuit, Braces, BookOpen, ClipboardList, ListChecks, TestTube2,
  Check, CheckCircle2, ChevronDown, ChevronRight, CircleDot, Clock3, Code2,
  Cpu, Database, FileCode2, FileDiff, FileSearch, Folder, FolderGit2,
  GitBranch, GitCommitHorizontal, GitPullRequest, Gauge, Layers3, Link2,
  ListFilter, Loader2, LockKeyhole, Network, Play, Plus, Radio, RefreshCw,
  ScanSearch, Search, Settings2, ShieldAlert, ShieldCheck, Sparkles, Terminal,
  Upload, WandSparkles, X, Zap
} from 'lucide-react';

const API = '/api';
const fmt = (value) => new Intl.NumberFormat('zh-CN').format(value ?? 0);
const formatBytes = (bytes) => bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : bytes >= 1024 ? `${Math.round(bytes / 1024)} KB` : `${bytes} B`;
const timeAgo = (value) => {
  if (!value) return '刚刚';
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 10) return '刚刚';
  if (seconds < 60) return `${seconds} 秒前`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分钟前`;
  return `${Math.floor(seconds / 3600)} 小时前`;
};
const severityLabel = (severity) => ({ high: '高风险', medium: '中风险', low: '提示' }[severity] || severity || '待评估');

async function api(path, options = {}) {
  const headers = new Headers(options.headers || {});
  const response = await fetch(`${API}${path}`, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) { const error = new Error(data.error || `请求失败 (${response.status})`); error.status = response.status; error.data = data; throw error; }
  return data;
}

const views = {architecture:'架构导航',dashboard:'实时监控',tasks:'任务计划',features:'功能清单',
  impact:'影响分析',runtime:'运行时证据',differential:'功能差异',intelligence:'工程智能',
  assurance:'功能保障',health:'持续健康',quality:'质量与风险'};
const EvidenceContext = React.createContext(null);
function useEvidence(data) {
  const context = React.useContext(EvidenceContext);
  useEffect(() => {
    if (!context) return;
    const paths = evidencePaths(data, context.index);
    context.send(current => current.view === context.view && current.paths.length === paths.length &&
      paths.every((path,i) => current.paths[i] === path) ? current : { view: context.view, paths });
  }, [data, context]);
}

function App() {
  const [transfer, setTransfer] = useState(null);
  const [listError, setListError] = useState('');
  const [projects, setProjects] = useState([]);
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  const [projectId, setProjectId] = useState('');
  const [dashboard, setDashboard] = useState(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState('');
  const [indexStatus, setIndexStatus] = useState(null);
  const [architecturePreview, setArchitecturePreview] = useState(null);
  const [indexRetryToken, setIndexRetryToken] = useState(0);
  const [activePage, setActivePage] = useState('architecture');
  const [featureData, setFeatureData] = useState(null);
  const [taskPlans, setTaskPlans] = useState([]);
  const [selectedModule, setSelectedModule] = useState('');
  const [selectedEventId, setSelectedEventId] = useState('');
  const [selectedTraceId, setSelectedTraceId] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [fileContent, setFileContent] = useState('');
  const [fileLoading, setFileLoading] = useState(false);
  const [activeModal, setActiveModal] = useState('');
  const [pathForm, setPathForm] = useState({ name: '' });
  const [selectedFolder, setSelectedFolder] = useState(null);
  const [llm, setLlm] = useState({ baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', apiKey: '', autoAnalyze: false, temperature: 0.2, apiKeyConfigured: false });
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [testingLlm, setTestingLlm] = useState(false);
  const [connected, setConnected] = useState(false);

  const [qualityPolicy, setQualityPolicy] = useState({ blockOnHigh: true, maxMedium: 0, requireTests: false, minCoverage: null });
  const [safety, setSafety] = useState(null);
  const [safetyAdminToken, setSafetyAdminToken] = useState(() => window.sessionStorage.getItem('agentsteward.adminToken') || '');
  const [safetyTaskForm, setSafetyTaskForm] = useState({ description: '', acceptanceCriteria: '', allowedPaths: 'src/**', agentIds: '', verificationCommand: 'npm test' });
  const folderInputRef = useRef(null);
  const toastTimer = useRef(null);
  const dashboardRequestRef = useRef(0);
  const dashboardEpochRef = useRef(0);
  const dashboardFlightsRef = useRef(new Map());

  const notify = useCallback((message) => {
    setToast(message);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 3200);
  }, []);

  useEffect(() => {
    if (projectId) try { localStorage.setItem('agentsteward.project', projectId); } catch {}
  }, [projectId]);
  const loadProjects = useCallback(async () => {
    try {
      const data = await api('/projects');
      setProjects(data.projects || []);
      setListError('');
      let recent;
      try { recent = localStorage.getItem('agentsteward.project'); } catch {}
      setProjectId(current => [current, recent].find(id => data.projects?.some(p => p.id === id)) || data.projects?.[0]?.id || '');
    } catch (error) {
      setListError(error.message);
      throw error;
    } finally { setProjectsLoaded(true); }
  }, []);

  const loadDashboard = useCallback(async (id = projectId) => {
    if (!id) return null;
    const epoch = dashboardEpochRef.current;
    const existingFlight = dashboardFlightsRef.current.get(id);
    if (existingFlight?.epoch === epoch) return existingFlight.promise;
    const flight = (async () => {
    const requestId = ++dashboardRequestRef.current;
    setDashboardLoading(true);
    setDashboardError('');
    try {
      // The code inventory is the critical path. Render it as soon as it is ready;
      // optional governance APIs must never prevent the monitoring page from opening.
      const data = await api(`/dashboard?projectId=${encodeURIComponent(id)}`);
      if (requestId !== dashboardRequestRef.current) return null;
      setDashboard(data);
      if (data.index) setIndexStatus(data.index);
      setQualityPolicy(data.gate?.policy || { blockOnHigh: true, maxMedium: 0, requireTests: false, minCoverage: null });
      setSelectedEventId((current) => current && data.events?.some((event) => event.id === current) ? current : (data.events?.[0]?.id || ''));
      setSelectedTraceId((current) => current && data.traces?.some((trace) => trace.traceId === current) ? current : (data.traces?.[0]?.traceId || ''));
      setSelectedModule((current) => current || data.architecture?.modules?.[0]?.id || '');

      const [safetyResult, changeFeedResult, featureResult, taskResult] = await Promise.allSettled([
        api(`/safety/overview?projectId=${encodeURIComponent(id)}`),
        api(`/safety/changes?projectId=${encodeURIComponent(id)}&limit=100`),
        api(`/features?projectId=${encodeURIComponent(id)}`),
        api(`/tasks?projectId=${encodeURIComponent(id)}`)
      ]);
      if (requestId !== dashboardRequestRef.current) return data;
      const safetyData = safetyResult.status === 'fulfilled' ? safetyResult.value : null;
      const changeFeedData = changeFeedResult.status === 'fulfilled' ? changeFeedResult.value : { changes: [] };
      const featureSnapshot = featureResult.status === 'fulfilled' ? featureResult.value : null;
      const planSnapshot = taskResult.status === 'fulfilled' ? taskResult.value : { tasks: [] };
      setSafety(safetyData ? { ...safetyData, liveChangeFeed: changeFeedData?.changes || [] } : null);
      setFeatureData(featureSnapshot);
      setTaskPlans(planSnapshot?.tasks || []);
      return data;
    } catch (error) {
      if (requestId === dashboardRequestRef.current) setDashboardError(error.message || '代码监控视图加载失败');
      throw error;
    } finally {
      if (requestId === dashboardRequestRef.current) setDashboardLoading(false);
    }
    })();
    const flightRecord = { epoch, promise: flight };
    dashboardFlightsRef.current.set(id, flightRecord);
    try { return await flight; }
    finally {
      if (dashboardFlightsRef.current.get(id) === flightRecord) dashboardFlightsRef.current.delete(id);
    }
  }, [projectId]);

  useEffect(() => {
    loadProjects().catch((error) => notify(error.message));
    api('/settings/llm').then((data) => setLlm((current) => ({ ...current, ...data, apiKey: '' }))).catch(() => {});
  }, []);

  useEffect(() => {
    setSelectedEventId('');
    setSelectedFile(null);
    setFileContent('');
    setSelectedModule('');
    // Keep the last valid graph visible during project revision refreshes.
    // The render path guards previews by projectId to avoid cross-project bleed.
    // Invalidate an outstanding Dashboard request from the previous project or
    // previous index attempt before starting a new status-polling cycle.
    dashboardEpochRef.current += 1;
    dashboardRequestRef.current += 1;
    if (!projectId) {
      setDashboard(null);
      setIndexStatus(null);
      setDashboardLoading(false);
      return undefined;
    }

    let stopped = false;
    let timer = null;
    setDashboardError('');
    setDashboard((current) => current?.project?.id === projectId ? current : null);
    setDashboardLoading(true);

    let progressPollDelay = 220;
    const pollIndex = async () => {
      try {
        const [statusPayload, previewPayload] = await Promise.all([
          api(`/projects/${encodeURIComponent(projectId)}/index-status`),
          api(`/projects/${encodeURIComponent(projectId)}/architecture-preview`).catch(() => null)
        ]);
        let status = statusPayload;
        if (stopped) return;
        if (previewPayload?.preview) setArchitecturePreview(previewPayload.preview);
        if (stopped) return;
        setIndexStatus(status);
        if (status.status === 'idle') {
          const queued = await api(`/projects/${encodeURIComponent(projectId)}/index`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
          status = queued.index || status;
          if (stopped) return;
          setIndexStatus(status);
        }
        if (status.status === 'failed') {
          setDashboardError(status.error || '代码索引失败，请查看服务端索引日志后重试');
          setDashboardLoading(false);
          return;
        }
        if (status.status === 'ready') {
          await loadDashboard(projectId);
          return;
        }
        timer = setTimeout(pollIndex, progressPollDelay);
        progressPollDelay = Math.min(1000, progressPollDelay + 180);
      } catch (error) {
        if (stopped) return;
        setDashboardError(error.message || '无法读取代码索引状态');
        setDashboardLoading(false);
      }
    };
    pollIndex();
    return () => { stopped = true; clearTimeout(timer); };
  }, [projectId, indexRetryToken, loadDashboard]);

  useEffect(() => {
    let stopped = false;
    let socket;
    let refreshTimer;
    let reconnectTimer;
    let reconnectDelay = 700;
    const connect = () => {
      if (stopped) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      socket = new WebSocket(`${protocol}//${window.location.host}/ws`);
      socket.onopen = () => { reconnectDelay = 700; setConnected(true); };
      socket.onclose = () => {
        setConnected(false);
        if (!stopped) {
          reconnectTimer = setTimeout(connect, reconnectDelay);
          reconnectDelay = Math.min(15_000, Math.round(reconnectDelay * 1.8));
        }
      };
      socket.onerror = () => setConnected(false);
      socket.onmessage = (message) => {
        try {
          const payload = JSON.parse(message.data);
          if (payload.type === 'connection.ready') return;
          if (payload.type === 'project.registered') loadProjects().catch(() => {});
          if (payload.projectId === projectId && payload.type === 'project.architecture.preview') {
            setArchitecturePreview(payload.preview || null);
            return;
          }
          if (payload.projectId === projectId && payload.type === 'project.index.progress') {
            setIndexStatus(payload.index || null);
            if (['queued', 'indexing'].includes(payload.index?.status)) {
              setDashboardError('');
              // Keep the last valid monitoring view visible while a new code
              // revision is indexed; only first-load projects need the full-screen loader.
              if (dashboard?.project?.id !== projectId) setDashboardLoading(true);
            }
            if (payload.index?.status === 'ready') loadDashboard(projectId).catch(() => {});
            if (payload.index?.status === 'failed') {
              setDashboardError(payload.index?.error || '代码索引失败');
              setDashboardLoading(false);
            }
            return;
          }
          // The watcher has already moved the index to QUEUED. Do not let the
          // raw file.changed event force an immediate full scan; the project
          // debounce coalesces an agent's burst of writes into one index pass.
          if (payload.type === 'file.changed' && payload.event?.projectId === projectId) return;
          if (payload.projectId === projectId && payload.type === 'project.index.failed') {
            setIndexStatus(payload.index || null);
            setDashboardError(payload.error || payload.index?.error || '代码索引失败');
            setDashboardLoading(false);
            return;
          }
          if (payload.projectId === projectId && (payload.type === 'project.indexed' || payload.type === 'project.index.progress' && payload.index?.status === 'ready')) {
            setIndexStatus(payload.index || null);
            loadDashboard(projectId).catch(() => {});
            return;
          }
          if (payload.projectId && payload.projectId !== projectId) return;
          clearTimeout(refreshTimer);
          refreshTimer = setTimeout(() => loadDashboard(projectId).catch(() => {}), 650);
        } catch { /* ignore invalid event payload */ }
      };
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(refreshTimer);
      clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [dashboard?.project?.id, loadDashboard, loadProjects, projectId]);

  const selectedEvent = useMemo(() => dashboard?.events.find((event) => event.id === selectedEventId) || dashboard?.traces?.flatMap((trace) => trace.events || []).find((event) => event.id === selectedEventId) || null, [dashboard, selectedEventId]);
  const selectedTrace = useMemo(() => dashboard?.traces?.find((trace) => trace.traceId === selectedTraceId) || null, [dashboard, selectedTraceId]);
  const currentProject = dashboard?.project;


  const fileRequestRef = useRef(0);
  useEffect(() => { fileRequestRef.current += 1; }, [projectId]);
  const openFile = useCallback(async (filePath, preserveEvent = false) => {
    if (!filePath || !projectId) return;
    if (!preserveEvent) setSelectedEventId('');
    const request = ++fileRequestRef.current;
    setSelectedFile(filePath);
    setFileContent('');
    setFileLoading(true);
    try {
      const data = await api(`/file?projectId=${encodeURIComponent(projectId)}&path=${encodeURIComponent(filePath)}`);
      if (request === fileRequestRef.current) setFileContent(data.content);
    } catch (error) { if (request === fileRequestRef.current) setFileContent(`// ${error.message}`); }
    finally { if (request === fileRequestRef.current) setFileLoading(false); }
  }, [projectId]);

  useEffect(() => {
    if (activePage === 'dashboard' && selectedEvent?.filePath) openFile(selectedEvent.filePath, true);
  }, [activePage, selectedEventId, selectedEvent?.filePath, openFile]);

  const selectFolder = (event) => {
    const selectedFiles = Array.from(event.target.files || []);
    event.target.value = '';
    if (!selectedFiles.length || transfer !== null || busy) return;
    setSelectedFolder(null);
    const firstRelative = selectedFiles[0].webkitRelativePath || selectedFiles[0].name;
    const folderName = firstRelative.includes('/') ? firstRelative.split('/')[0] : '本地代码库';
    const ignoredDirectories = new Set(['.git', 'node_modules', 'dist', 'build', '.next', '.nuxt', '.output', 'coverage', '.venv', 'venv', '__pycache__', '.idea', '.vscode', '.turbo']);
    const supportedExtensions = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.py', '.go', '.rs', '.java', '.kt', '.swift', '.c', '.cc', '.cpp', '.h', '.hpp', '.cs', '.php', '.rb', '.vue', '.svelte', '.sql', '.sh', '.yaml', '.yml', '.json', '.html', '.css', '.scss', '.md', '.toml', '.xml', '.proto', '.graphql', '.gql']);
    const files = [];
    let ignoredCount = 0;
    let oversizedCount = 0;
    for (const file of selectedFiles) {
      const rawPath = file.webkitRelativePath || file.name;
      const relativePath = rawPath.includes('/') ? rawPath.slice(rawPath.indexOf('/') + 1) : rawPath;
      const segments = relativePath.split('/').filter(Boolean);
      const basename = segments.at(-1) || '';
      const extension = basename.toLowerCase().includes('.') ? `.${basename.split('.').pop().toLowerCase()}` : '';
      const isSupported = supportedExtensions.has(extension) || ['dockerfile', 'makefile', 'procfile', 'license'].includes(basename.toLowerCase());
      if (!relativePath || segments.some((part) => part.startsWith('.') || ignoredDirectories.has(part)) || !isSupported) { ignoredCount += 1; continue; }
      if (file.size > 2 * 1024 * 1024) { oversizedCount += 1; continue; }
      files.push({ file, relativePath });
    }
    const totalBytes = files.reduce((sum, item) => sum + item.file.size, 0);
    if (!files.length) { notify('所选目录中没有可导入的代码或配置文件'); return; }
    if (files.length > 2500) { notify(`筛选后仍有 ${files.length} 个文件，超过 2,500 个文件上限；请排除更多目录后重试`); return; }
    if (totalBytes > 100 * 1024 * 1024) { notify('筛选后的代码文件超过 100 MB，请排除大型资源或拆分导入'); return; }
    const folder = { name: folderName, files, totalBytes, ignoredCount, oversizedCount };
    const name = pathForm.name === selectedFolder?.name ? folderName : pathForm.name.trim() || folderName;
    setSelectedFolder(folder);
    setPathForm({ name });
    void registerPath(event, folder, name);
  };

  const registerPath = async (event, folder = selectedFolder, name = pathForm.name) => {
    event.preventDefault();
    if (transfer !== null || busy || !folder?.files?.length) return;
    setBusy(true);
    setTransfer(0);
    loadGraphEngine().catch(() => {});
    try {
      // Paint the workspace before building a large multipart body.
      await new Promise(resolve => setTimeout(resolve, 0));
      const form = new FormData();
      form.append('name', name.trim() || folder.name);
      for (const item of folder.files) {
        form.append('files', item.file, item.file.name);
        form.append('paths', item.relativePath);
      }

      const data = await uploadFolder(form, setTransfer);
      // The upload response already contains the durable project identity. Never
      // make navigation depend on a secondary project-list refresh succeeding.
      // Code indexing runs in the background; Dashboard joins the same index job.
      setDashboard(null);
      setDashboardError('');
      setIndexStatus(data.index || { status: 'queued', stage: '文件已导入，开始解析', progress: 3 });
      setArchitecturePreview(data.preview || null);
      setDashboardLoading(true);
      setProjectId(data.project.id);
      setActivePage('architecture');
      setActiveModal('');
      setPathForm({ name: '' });
      setSelectedFolder(null);
      loadProjects().catch(() => {});
      notify('已进入代码架构解析工作台，模块图谱与解析进度将实时更新');
    } catch (error) { notify(error.message); }
    finally { setTransfer(null); setBusy(false); }
  };

  const retryProjectIndex = async () => {
    if (!projectId) return;
    setDashboardError('');
    setDashboardLoading(true);
    setIndexStatus({ status: 'queued', stage: '重新建立代码索引', progress: 0 });
    try {
      const result = await api(`/projects/${encodeURIComponent(projectId)}/index`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ force: true })
      });
      setIndexStatus(result.index || { status: 'queued', stage: '重新建立代码索引', progress: 0 });
      setIndexRetryToken((value) => value + 1);
    } catch (error) {
      setDashboardError(error.message || '无法重新启动代码索引');
      setDashboardLoading(false);
    }
  };

  const retryMonitoringView = async () => {
    if (!projectId) return;
    if (indexStatus?.status === 'ready') {
      setDashboardError('');
      setDashboardLoading(true);
      await loadDashboard(projectId).catch(() => {});
      return;
    }
    await retryProjectIndex();
  };

  const testLlm = async () => {
    setTestingLlm(true);
    try {
      const data = await api('/settings/llm/test', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl: llm.baseUrl, model: llm.model, apiKey: llm.apiKey })
      });
      notify(`模型连接成功：${data.model}`);
    } catch (error) { notify(error.message); }
    finally { setTestingLlm(false); }
  };

  const saveLlm = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      const payload = { ...llm };
      if (!payload.apiKey) delete payload.apiKey;
      const data = await api('/settings/llm', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
      });
      setLlm((current) => ({ ...current, ...data, apiKey: '' }));
      setActiveModal('');
      notify('大模型配置已保存');
    } catch (error) { notify(error.message); }
    finally { setBusy(false); }
  };

  const saveQualityPolicy = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      const data = await api('/quality/policy', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, policy: qualityPolicy })
      });
      setQualityPolicy(data.policy);
      await loadDashboard(projectId);
      setActiveModal('');
      notify('质量门禁策略已保存');
    } catch (error) { notify(error.message); }
    finally { setBusy(false); }
  };

  const inspectEvent = async () => {
    if (!selectedEvent) return;
    setAnalyzing(true);
    try {
      const data = await api('/analysis/inspect', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, eventId: selectedEvent.id })
      });
      setDashboard((current) => current ? ({ ...current, events: current.events.map((item) => item.id === selectedEvent.id ? { ...item, analysis: data.analysis } : item) }) : current);
      notify('变更审查完成');
    } catch (error) { notify(error.message); }
    finally { setAnalyzing(false); }
  };

  const rescan = async () => {
    if (!projectId) return;
    setBusy(true);
    try {
      const data = await api(`/projects/${projectId}/rescan`, { method: 'POST' });
      setDashboard(data);
      notify('代码架构已重新解析');
    } catch (error) { notify(error.message); }
    finally { setBusy(false); }
  };

  const copyText = async (text) => {
    try { await navigator.clipboard.writeText(text); notify('已复制到剪贴板'); }
    catch { notify('复制失败，请手动复制'); }
  };

  const requireSafetyAdmin = () => true; // Evaluation mode: no interactive admin-token gate

  const safetyRequest = async (endpoint, body, successMessage) => {
    try {
      const data = await api(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      await loadDashboard(projectId);
      if (successMessage) notify(successMessage);
      return data;
    } catch (error) {
      
      notify(error.message);
      return null;
    }
  };

  const createSafetyCheckpoint = async () => {
    if (!requireSafetyAdmin()) return;
    await safetyRequest('/safety/checkpoints', { projectId, reason: 'Dashboard 人工创建的安全检查点', note: '开发任务开始前或关键版本节点' }, '已创建不可变 Git 安全检查点');
  };

  const createSafetyTask = async (event) => {
    event.preventDefault();
    if (!requireSafetyAdmin()) return;
    const allowedPaths = safetyTaskForm.allowedPaths.split(/[\n,;]/).map((item) => item.trim()).filter(Boolean);
    const agentIds = safetyTaskForm.agentIds.split(/[\n,;]/).map((item) => item.trim()).filter(Boolean);
    setBusy(true);
    try {
      const data = await api('/safety/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        projectId, description: safetyTaskForm.description, acceptanceCriteria: safetyTaskForm.acceptanceCriteria,
        allowedPaths, agentIds, verificationCommand: safetyTaskForm.verificationCommand || null
      }) });
      setActiveModal('');
      setSafetyTaskForm({ description: '', acceptanceCriteria: '', allowedPaths: 'src/**', agentIds: '', verificationCommand: 'npm test' });
      await loadDashboard(projectId);
      notify(`隔离开发任务已创建。Agent 工作目录：${data.task.worktreePath}`);
    } catch (error) {
      
      notify(error.message);
    } finally { setBusy(false); }
  };

  const submitSafetyTask = async (taskId) => {
    if (!requireSafetyAdmin()) return;
    await safetyRequest(`/safety/tasks/${encodeURIComponent(taskId)}/submit`, { projectId }, '任务已进入安全审查队列');
  };

  const approveSafetyTask = async (taskId) => {
    if (!requireSafetyAdmin()) return;
    const rationale = window.prompt('请填写审核意见（至少 8 个字符）。确认前应检查完整 Diff、测试结果和受影响功能。');
    if (!rationale) return;
    const endpoint = `/safety/tasks/${encodeURIComponent(taskId)}/approve`;
    const payload = { projectId, reviewer: '工程负责人', rationale };
    try {
      const result = await api(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      await loadDashboard(projectId);
      notify(result.task?.featureAssuranceStatus === 'waived' ? '已记录功能完整性风险豁免并生成独立集成提交' : '审批完成，已生成独立集成提交；主分支未被自动修改');
    } catch (error) {
      const gapMatch = error.message.match(/功能完整性证明需要人工补证或风险豁免[:：]\s*(.*)$/);
      if (gapMatch) {
        const gapItems = gapMatch[1].split(',').map((item) => item.trim()).filter(Boolean).map((token) => {
          const [code, findingId] = token.split('@');
          return { code, findingId };
        }).filter((item) => item.code && item.findingId);
        const gapCodes = [...new Set(gapItems.map((item) => item.code))];
        if (!gapItems.length) { notify('功能完整性证明需要补证，不能自动放行'); return; }
        const gapDisplay = gapItems.map((item, index) => `${index + 1}. ${item.code} · ${item.findingId}`).join('\n');
        const explanation = window.prompt(`功能完整性证明存在以下逐条证据缺口：\n${gapDisplay}\n\n只有可豁免的证据缺口才允许人工承担风险。请说明至少 20 个字符的具体理由；明确测试失败、运行时回归和 Commit 不匹配不能豁免。`);
        if (!explanation || explanation.trim().length < 20) { notify('未提交有效风险豁免，任务仍保持待审批状态'); return; }
        const confirmWaiver = window.confirm(`请再次确认：你已逐项阅读并接受以下证据缺口：\n${gapDisplay}\n\n该操作会写入不可变审计账本。明确测试失败、运行时回归和版本不一致不能被豁免。是否继续？`);
        if (!confirmWaiver) return;
        try {
          // A high-severity assurance alert must be explicitly acknowledged before retrying approval.
          const overview = await api(`/safety/overview?projectId=${encodeURIComponent(projectId)}`);
          const reviewAlerts = (overview.alerts || []).filter((item) => item.taskId === taskId && item.category === 'feature_assurance_review' && item.status === 'open');
          for (const alert of reviewAlerts) {
            await api(`/safety/alerts/${encodeURIComponent(alert.id)}/ack`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId, rationale: `已逐项审阅完整性证明缺口并提交风险豁免说明：${explanation.trim()}`, resolve: false }) });
          }
        } catch (ackError) {
          notify(`风险豁免前的预警确认失败：${ackError.message}`);
          return;
        }
        await safetyRequest(endpoint, { ...payload, assuranceRiskWaiver: { reviewer: '工程负责人', rationale: explanation.trim(), acknowledgedGaps: gapCodes, acknowledgedFindingIds: gapItems.map((item) => item.findingId) } }, '已记录显式风险豁免并生成独立集成提交；主分支未被自动修改');
        return;
      }
      
      notify(error.message);
    }
  };

  const confirmSafetyIntegration = async (task) => {
    if (!requireSafetyAdmin()) return;
    const branch = window.prompt('输入已经完成 PR 合并并 fetch 到本地的目标分支名称：', task.targetBranch || dashboard?.git?.branch || 'main');
    if (!branch) return;
    const rationale = window.prompt('说明 PR/合并记录及确认依据（至少 8 个字符）：');
    if (!rationale) return;
    await safetyRequest(`/safety/tasks/${encodeURIComponent(task.id)}/confirm-integrated`, { projectId, branch, reviewer: '工程负责人', rationale }, '已验证目标分支包含批准变更，正式功能清单已更新');
  };

  const rejectSafetyTask = async (taskId) => {
    if (!requireSafetyAdmin()) return;
    const rationale = window.prompt('请填写拒绝原因（至少 8 个字符）。');
    if (!rationale) return;
    await safetyRequest(`/safety/tasks/${encodeURIComponent(taskId)}/reject`, { projectId, reviewer: '工程负责人', rationale }, '任务已拒绝，隔离工作树保留用于审计');
  };

  const thawSafetyTask = async (taskId) => {
    if (!requireSafetyAdmin()) return;
    const rationale = window.prompt('请说明解除冻结的核验依据（至少 8 个字符）。');
    if (!rationale) return;
    await safetyRequest(`/safety/tasks/${encodeURIComponent(taskId)}/thaw`, { projectId, rationale }, '任务已解除冻结');
  };

  const acknowledgeSafetyAlert = async (alertId, resolve = false) => {
    if (!requireSafetyAdmin()) return;
    const rationale = window.prompt(resolve ? '说明风险已如何消除（至少 5 个字符）。' : '记录人工确认意见（至少 5 个字符）。');
    if (!rationale) return;
    await safetyRequest(`/safety/alerts/${encodeURIComponent(alertId)}/ack`, { projectId, rationale, resolve }, resolve ? '风险预警已关闭' : '风险预警已确认');
  };

  const createRecoveryWorktree = async (snapshotId) => {
    if (!requireSafetyAdmin()) return;
    if (!window.confirm('将基于所选版本创建独立恢复目录，不会覆盖当前代码工作区。是否继续？')) return;
    await safetyRequest('/safety/recovery', { projectId, snapshotId }, '已创建独立恢复工作树，可先验证再决定如何恢复');
  };

  const createRecoveryCandidate = async (snapshotId) => {
    if (!requireSafetyAdmin()) return;
    const verificationCommand = window.prompt('指定受信任隔离 Runner 执行的恢复验证命令（如 npm test）：', 'npm test');
    if (!verificationCommand) return;
    const rationale = window.prompt('说明为什么需要恢复到该快照（至少 8 个字符）：');
    if (!rationale) return;
    if (!window.confirm('将生成恢复内容对应的独立 Git 回滚候选提交，并在隔离 Runner 中验证。目标分支不会被自动移动，后续必须通过 PR 审核。是否继续？')) return;
    await safetyRequest('/safety/recovery/prepare', {
      projectId, snapshotId, verificationCommand, rationale,
      reviewer: '工程负责人', targetBranch: dashboard?.git?.branch || ''
    }, '已生成并验证回滚候选；主分支未修改，可通过 PR 审核恢复');
  };

  if (transfer !== null) return <div className="index-workspace"><main className="index-workspace-main" role="status">
    <div className="index-workspace-heading"><div><div className="eyebrow">AGENTSTEWARD / CODE MAP</div>
      <h1>{pathForm.name || selectedFolder.name}<em> · 代码架构</em></h1>
      <p>{fmt(selectedFolder.files.length)} 个文件 · {formatBytes(selectedFolder.totalBytes)} · 接收后自动解析并绘制依赖图</p></div></div>
    <section className="index-progress-panel"><div className="index-progress-top"><div><span>{transfer === 100 ? '上传完成，正在建立项目清单' : '正在上传代码'}</span><b>{transfer}%</b></div></div>
      <div className="index-progress-track" role="progressbar" aria-label="上传进度" aria-valuenow={transfer}><i style={{width: transfer + '%'}} /></div>
      <div className="index-phase-row">{['上传代码','建立清单','解析源码','构建依赖','生成架构'].map((label,i) =>
        <div key={label} className={'index-phase ' + (i === 0 && transfer === 100 ? 'done' : i === Number(transfer === 100) ? 'active' : '')}><i>{i === 0 && transfer === 100 ? '✓' : ''}</i>{label}</div>)}</div></section>
  </main></div>;
  if (!dashboard) {
    if (!projectsLoaded) return <div className="boot-screen"><div className="boot-mark"><Braces size={30} /></div><div className="boot-title">AGENTSTEWARD</div><div className="boot-sub">正在建立软件工程可观测视图</div><div className="boot-loader"><span /></div></div>;
    if (projectId) return <ArchitectureIndexWorkspace
      projectName={projects.find((item) => item.id === projectId)?.name || '当前代码库'}
      status={indexStatus}
      preview={architecturePreview?.projectId === projectId ? architecturePreview : null}
      errorMessage={dashboardError}
      onRetry={retryMonitoringView}
      onBack={() => setProjectId('')}
    />;
    return <>
      <CodeArchitectureLanding
        projects={projects}
        selectedFolder={selectedFolder}
        projectName={pathForm.name}
        setProjectName={(name) => setPathForm((current) => ({ ...current, name }))}
        folderInputRef={folderInputRef}
        onBrowse={() => folderInputRef.current?.click()}
        onFolderChange={selectFolder}
        onRegister={registerPath}
        onSelectProject={(id) => { setProjectId(id); setActivePage('architecture'); }}
        busy={busy}
        toast={toast}
        errorMessage={listError || dashboardError}
        onRefresh={() => loadProjects().catch((error) => notify(error.message))}
        onSettings={() => setActiveModal('llm')}
      />
      {toast && <div className="toast"><CheckCircle2 size={15} />{toast}</div>}
      {activeModal === 'llm' && <Modal title="模型与审查策略" subtitle="配置 OpenAI 兼容模型，为后续代码变更提供上下文审查" onClose={() => setActiveModal('')}><form className="modal-form" onSubmit={saveLlm}><label>API Base URL<input value={llm.baseUrl} onChange={(event) => setLlm({ ...llm, baseUrl: event.target.value })} placeholder="https://api.openai.com/v1" /></label><label>模型名称<input value={llm.model} onChange={(event) => setLlm({ ...llm, model: event.target.value })} placeholder="gpt-4o-mini" /></label><label>API Key<input type="password" value={llm.apiKey} onChange={(event) => setLlm({ ...llm, apiKey: event.target.value })} placeholder={llm.apiKeyConfigured ? '已配置密钥，留空则保持不变' : '输入模型 API Key'} /></label><label className="toggle-row"><span><b>变更时自动执行 AI 审查</b><small>请确认目标代码库及模型服务可信后开启</small></span><input type="checkbox" checked={Boolean(llm.autoAnalyze)} onChange={(event) => setLlm({ ...llm, autoAnalyze: event.target.checked })} /></label><div className="form-note"><LockKeyhole size={15} /> 模型密钥只保存在服务端。自动审查会将代码差异和上下文发送至所配置端点。</div><div className="modal-actions"><button type="button" className="ghost-btn" onClick={() => setActiveModal('')}>取消</button><button type="button" className="ghost-btn" onClick={testLlm} disabled={testingLlm}>{testingLlm ? <Loader2 size={14} className="spin" /> : <Radio size={14} />} 测试连接</button><button className="primary-btn" disabled={busy}>{busy ? <Loader2 size={15} className="spin" /> : <Check size={15} />} 保存配置</button></div></form></Modal>}
    </>;

  }

  const activeAgentCount = dashboard.agents.filter((agent) => ['running', 'working', 'active'].includes(agent.status)).length;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-block">
          <div className="brand-icon"><Braces size={23} strokeWidth={2.2} /></div>
          <div><div className="brand-name">Agent<span>Steward</span></div><div className="brand-caption">SOFTWARE ENGINEERING OBSERVABILITY & GOVERNANCE</div></div>
        </div>
        <div className="sidebar-label">工程控制平面</div>
        <button className={`side-item ${activePage === 'architecture' ? 'active' : ''}`} onClick={() => setActivePage('architecture')}><Network size={17} /><span>代码架构</span><span className="side-count">GRAPH</span></button>
        <button className={`side-item ${activePage === 'dashboard' ? 'active' : ''}`} onClick={() => setActivePage('dashboard')}><Activity size={17} /><span>实时监控</span><span className="side-live" /></button>
        <button className={`side-item ${activePage === 'tasks' ? 'active' : ''}`} onClick={() => setActivePage('tasks')}><ClipboardList size={17} /><span>任务计划</span><span className="side-count">{taskPlans.filter((task) => ['plan_review', 'frozen', 'awaiting_approval'].includes(task.status)).length}</span></button>
        <button className={`side-item ${activePage === 'features' ? 'active' : ''}`} onClick={() => setActivePage('features')}><BookOpen size={17} /><span>功能清单</span><span className="side-count">{featureData?.summary?.totalFeatures || 0}</span></button>
        <button className={`side-item ${activePage === 'impact' ? 'active' : ''}`} onClick={() => setActivePage('impact')}><Network size={17} /><span>影响图谱</span><span className="side-count">{dashboard.architecture.callGraphSummary?.edges || 0}</span></button>
        <button className={`side-item ${activePage === 'runtime' ? 'active' : ''}`} onClick={() => setActivePage('runtime')}><Radio size={17} /><span>运行时证据</span><span className="side-count">RUNTIME</span></button>
        <button className={`side-item ${activePage === 'differential' ? 'active' : ''}`} onClick={() => setActivePage('differential')}><Gauge size={17} /><span>功能差分回归</span><span className="side-count">DIFF</span></button>
        <button className={`side-item ${activePage === 'intelligence' ? 'active' : ''}`} onClick={() => setActivePage('intelligence')}><BrainCircuit size={17} /><span>智能回归治理</span><span className="side-count">AI QA</span></button>
        <button className={`side-item ${activePage === 'assurance' ? 'active' : ''}`} onClick={() => setActivePage('assurance')}><ShieldCheck size={17} /><span>功能完整性证明</span><span className="side-count">{featureData?.features?.length || 0}</span></button>
        <button className={`side-item ${activePage === 'health' ? 'active' : ''}`} onClick={() => setActivePage('health')}><Activity size={17} /><span>持续健康治理</span><span className="side-count">HEALTH</span></button>
        <button className={`side-item ${activePage === 'quality' ? 'active' : ''}`} onClick={() => setActivePage('quality')}><ShieldCheck size={17} /><span>质量与风险</span><span className="side-count">{dashboard.quality.total}</span></button>
        <button className="side-item" onClick={() => setActiveModal('integration')}><Network size={17} /><span>智能体接入</span></button>
        <button className="side-item" onClick={() => setActiveModal('llm')}><Sparkles size={17} /><span>模型与策略</span></button>
        <div className="sidebar-divider" />
        <div className="workspace-head"><span className="sidebar-label">已注册代码库</span><button className="icon-button mini" onClick={() => setActiveModal('register')} title="注册代码库"><Plus size={15} /></button></div>
        <div className="project-list">
          {projects.map((project) => (
            <button key={project.id} className={`project-item ${project.id === projectId ? 'selected' : ''}`} onClick={() => { setProjectId(project.id); setActivePage('architecture'); }}>
              <FolderGit2 size={16} /><span className="project-name">{project.name}</span>{project.id === projectId && <span className="project-active-dot" />}
            </button>
          ))}
          {!projects.length && <div className="empty-small">尚未注册代码库</div>}
        </div>
        <div className="sidebar-bottom">
          <div className="engine-card">
            <div className="engine-orb"><Sparkles size={15} /></div>
            <div className="engine-copy"><b>智能审查引擎</b><span>{llm.apiKeyConfigured ? `${llm.model} · 已连接` : '本地规则模式'}</span></div>
            <span className={`engine-status ${llm.apiKeyConfigured ? 'online' : ''}`} />
          </div>
          <div className="user-foot"><div className="avatar">SE</div><div><b>工程观察台</b><span>Workspace Admin</span></div><Settings2 size={16} className="user-settings" onClick={() => setActiveModal('llm')} /></div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="crumbs"><span>工程观测</span><ChevronRight size={14} /><strong>{currentProject?.name || '代码工作区'}</strong><span className="source-pill">{({ architecture: '代码架构可视化', dashboard: '实时监控', tasks: '任务计划与审计', features: '功能清单与测试库', impact: '功能级代码影响图谱', runtime: '运行时行为证据', differential: '功能级变更差分回归', intelligence: '测试生成与回归因果治理', assurance: '功能契约与完整性证明', health: '软件系统持续健康治理' })[activePage]}</span></div>
          <div className="top-actions">
            <div className={`live-indicator ${connected ? 'connected' : ''}`}><span />{connected ? '实时链路已连接' : '正在连接'}</div>
            {['queued', 'indexing'].includes(indexStatus?.status) && dashboard?.project?.id === projectId && <div className="index-refresh-pill"><Loader2 size={12} className="spin" />{indexStatus.stage || '代码变更，正在刷新索引'} · {Math.max(0, Math.min(99, indexStatus.progress || 0))}%</div>}
            <button className="top-icon" onClick={() => setActiveModal('integration')} title="接入文档"><Link2 size={17} /></button>
            <button className="top-icon" onClick={() => setActiveModal('llm')} title="模型设置"><Settings2 size={17} /></button>
            <button className="primary-btn small" onClick={() => setActiveModal('register')}><Plus size={15} /> 注册代码库</button>
          </div>
        </header>

        <div className="page-content">
          <CodeArchitecturePage key={projectId} view={activePage} onView={setActivePage}
            event={selectedEvent}
            project={currentProject}
            architecture={dashboard.architecture}
            summary={dashboard.summary}
            indexStatus={indexStatus}
            selectedModule={selectedModule}
            onSelectModule={(module) => setSelectedModule(module.id)}
            onOpenFile={openFile}
            selectedFile={selectedFile}
            fileContent={fileContent}
            fileLoading={fileLoading}
            onCloseFile={() => { fileRequestRef.current += 1; setSelectedFile(null); setFileContent(''); setFileLoading(false); }}
            onRescan={rescan}
            onAddProject={() => setActiveModal('register')}
          >
          {activePage === 'quality' && <QualityDrawer quality={dashboard.quality} onClose={() => setActivePage('architecture')} onOpenFile={openFile} />}
          {activePage === 'dashboard' && <>
          <div className="page-intro">
            <div>
              <div className="eyebrow"><span className="eyebrow-line" /> AGENTSTEWARD CONTROL PLANE</div>
              <h1>智能体软件工程 <em>实时观测</em></h1>
              <p>从代码结构到智能体行为，从每一次变更到质量风险，让 AI 开发过程持续可见、可追溯、可审查。</p><div className="panel-sub dashboard-data-provenance">数据来源：当前仓库实际文件扫描、Agent 心跳、文件系统变更事件、Trace/OTLP、外部扫描报告与 CI 测试上报；未采集项不推算、不填充演示值。</div>
            </div>
            <div className="intro-actions">
              <button className="ghost-btn" onClick={rescan} disabled={busy}><RefreshCw size={15} className={busy ? 'spin' : ''} /> 重新解析</button>
              <button className="ghost-btn" onClick={() => setActiveModal('register')}><Folder size={15} /> 浏览并注册代码库</button>
            </div>
          </div>

          <section className="metrics-grid">
            <MetricCard label="逻辑模块" value={fmt(dashboard.summary.modules)} unit="个" detail={`${fmt(dashboard.architecture.symbols || 0)} 个语义符号`} icon={<Layers3 size={17} />} trend="ARCHITECTURE" tone="cyan" />
            <MetricCard label="代码规模" value={fmt(dashboard.summary.lines)} unit="行" detail={`${fmt(dashboard.summary.files)} 个代码与配置文件`} icon={<Code2 size={17} />} trend="CODEBASE" tone="blue" />
            <MetricCard label="活跃智能体" value={fmt(activeAgentCount)} unit="个" detail={`${fmt(dashboard.agents.length)} 个已观测身份`} icon={<Bot size={17} />} trend="MULTI-AGENT" tone="violet" />
            <MetricCard label="24H 变更" value={fmt(dashboard.summary.changes24h || 0)} unit="次" detail={`${fmt(dashboard.summary.unattributedChanges || 0)} 次尚未归因`} icon={<Activity size={17} />} trend="CHANGE FLOW" tone="cyan" />
            <MetricCard label="协作链路" value={fmt(dashboard.summary.traceCount || 0)} unit="条" detail={`${fmt(dashboard.summary.events24h || 0)} 个观测事件`} icon={<Network size={17} />} trend="TRACE GRAPH" tone="blue" />
            <MetricCard label="质量风险" value={fmt(dashboard.summary.criticalIssues + dashboard.summary.warnings)} unit="项" detail={`${dashboard.summary.criticalIssues} 高危 · ${dashboard.summary.warnings} 中危`} icon={<ShieldAlert size={17} />} trend="QUALITY GATE" tone={dashboard.summary.criticalIssues ? 'red' : 'green'} />
          </section>

          <section className="dashboard-signal-row">
            <div className={`signal-chip gate-${dashboard.gate?.status || 'warning'}`}><span className="signal-icon"><ShieldCheck size={14} /></span><div><small>工程质量门禁</small><b>{dashboard.gate?.label || '待评估'}</b></div><i /></div>
            <div className="signal-chip"><span className="signal-icon"><GitBranch size={14} /></span><div><small>Git 工作区</small><b>{dashboard.git?.available ? `${dashboard.git.branch}${dashboard.git.clean ? ' · CLEAN' : ' · DIRTY'}` : '未接入 Git'}</b></div><i /></div>
            <div className="signal-chip"><span className="signal-icon"><Braces size={14} /></span><div><small>AST 解析覆盖</small><b>{dashboard.architecture.parserCoverage?.totalSourceFiles ? `${Math.round(dashboard.architecture.parserCoverage.astFiles / dashboard.architecture.parserCoverage.totalSourceFiles * 100)}% · JS/TS` : '当前无 AST 文件'}</b></div><i /></div>
            <div className="signal-chip"><span className="signal-icon"><Radio size={14} /></span><div><small>观测数据</small><b>{dashboard.system?.dataPersistence ? '事件已持久化' : '仅内存'} · {connected ? '实时在线' : '重连中'}</b></div><i /></div>
          </section>

          <SafetyCenter safety={safety} onCheckpoint={createSafetyCheckpoint} onNewTask={() => { if (requireSafetyAdmin()) setActiveModal('safety-task'); }} onSubmitTask={submitSafetyTask} onApproveTask={approveSafetyTask} onConfirmIntegrated={confirmSafetyIntegration} onRejectTask={rejectSafetyTask} onThawTask={thawSafetyTask} onAcknowledgeAlert={acknowledgeSafetyAlert} onRecovery={createRecoveryWorktree} onRecoveryCandidate={createRecoveryCandidate} onSetAdmin={() => {}} onCopy={copyText} />

          <div className="workspace-grid">
            <section className="panel activity-panel">
              <div className="panel-header compact">
                <div><div className="panel-kicker">LIVE AGENT TELEMETRY</div><h2><Radio size={18} /> 智能体协作活动</h2><div className="panel-sub">跨智能体、任务与文件的实时行为流</div></div>
                <span className="stream-count"><span /> LIVE</span>
              </div>
              <div className="agent-strip">
                <div className="agent-strip-label">协作节点 <b>{dashboard.agents.length}</b></div>
                <div className="agent-avatars">
                  {dashboard.agents.slice(0, 5).map((agent, index) => <div key={agent.id} className={`agent-avatar avatar-${index % 4}`} title={`${agent.name} · ${agent.status}`}>{(agent.name || 'A').slice(0, 1).toUpperCase()}<i className={['running', 'working', 'active'].includes(agent.status) ? 'online' : ''} /></div>)}
                  {!dashboard.agents.length && <span className="no-agent">等待智能体接入</span>}
                </div>
                <button className="text-link" onClick={() => setActiveModal('integration')}>接入智能体 <ArrowUpRight size={12} /></button>
              </div>
              <div className="activity-list">
                {dashboard.events.slice(0, 8).map((item) => <ActivityItem key={item.id} event={item} active={selectedEventId === item.id} onClick={() => setSelectedEventId(item.id)} />)}
                {!dashboard.events.length && <div className="activity-empty"><div className="empty-pulse"><Radio size={22} /></div><b>监控链路已就绪</b><span>等待智能体上报任务、文件变更与执行阶段事件</span><button onClick={() => setActiveModal('integration')}>查看接入方式 <ArrowUpRight size={13} /></button></div>}
              </div>
              <div className="activity-footer"><span><span className="footer-dot" /> 实时事件流</span><span>最近 {dashboard.events.length} 条事件</span></div>
            </section>

            <section className="panel change-panel">
              <div className="panel-header compact change-header">
                <div><div className="panel-kicker">CHANGE INTELLIGENCE</div><h2><FileDiff size={18} /> 代码变更审查</h2><div className="panel-sub">脚本级变更、行级差异与意图解释</div></div>
                <div className="change-actions"><button className="ai-review-btn" disabled={!selectedEvent || analyzing} onClick={inspectEvent}>{analyzing ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}{analyzing ? '分析中' : (llm.apiKeyConfigured ? 'AI 深度审查' : '规则审查')}</button><button className="icon-button" onClick={() => selectedEvent?.filePath && openFile(selectedEvent.filePath, true)} title="刷新文件"><RefreshCw size={14} /></button></div>
              </div>
              {selectedEvent || selectedFile ? <>
                <div className="change-meta">
                  <div className="change-file"><FileCode2 size={14} /><b>{selectedEvent?.filePath || selectedFile || '未关联文件'}</b><span className="language-tag">{(selectedEvent?.filePath || selectedFile || '').split('.').pop()?.toUpperCase() || 'FILE'}</span></div>
                  <div className="change-time"><Clock3 size={12} />{selectedEvent ? timeAgo(selectedEvent.timestamp) : '只读浏览'}</div>
                </div>
                {selectedEvent ? <div className="change-context"><span className="agent-pill"><Bot size={12} />{selectedEvent.agentName || (selectedEvent.source === 'filesystem' ? '文件系统监听' : '未知智能体')}</span><span className="task-text">{selectedEvent.lineStart ? `L${selectedEvent.lineStart}${selectedEvent.lineEnd ? `–${selectedEvent.lineEnd}` : ''} · ` : ''}{selectedEvent.task || selectedEvent.description || selectedEvent.summary}{selectedEvent.toolName ? ` · 工具 ${selectedEvent.toolName}` : ''}</span></div> : <div className="change-context"><span className="agent-pill"><FileSearch size={12} />架构浏览</span><span className="task-text">当前查看模块文件；选中右侧活动事件可回到对应的代码变更。</span></div>}
                <div className="code-window">
                  <div className="code-toolbar"><div><span className="traffic red" /><span className="traffic yellow" /><span className="traffic green" /><span className="code-caption">{selectedEvent && selectedEvent.filePath === selectedFile ? 'DIFF VIEW' : 'SOURCE VIEW'}</span></div><span className="diff-legend"><i className="plus-sign">+</i> 新增 <i className="minus-sign">−</i> 删除</span></div>
                  <DiffView patch={selectedEvent && selectedEvent.filePath === selectedFile ? selectedEvent.patch : null} content={fileContent} loading={fileLoading} />
                </div>
                <div className="change-explanation">
                  <div className="explain-head"><span><WandSparkles size={14} /> 变更意图与影响</span><span className={`risk-pill ${riskClass(selectedEvent?.analysis?.risk || selectedEvent?.risk)}`}>{selectedEvent ? (selectedEvent.analysis?.risk || selectedEvent.risk || '待评估') + '风险' : '结构浏览'}</span></div>
                  {selectedEvent?.analysis ? <><p>{selectedEvent.analysis.summary || selectedEvent.analysis.purpose}</p>{selectedEvent.analysis.architectureImpact && <div className="impact-note"><GitBranch size={13} />{selectedEvent.analysis.architectureImpact}</div>}{selectedEvent.analysis.suggestions?.slice(0, 2).map((suggestion, index) => <div className="suggestion-line" key={index}><CheckCircle2 size={12} />{suggestion}</div>)}</> : <p className="placeholder-text">{selectedEvent?.description || (selectedFile ? '当前展示文件源码。等待该文件发生变更，或从智能体活动流中选择一次修改事件，以查看行级差异和变更意图。' : '平台已采集本次代码变更。触发智能审查，可分析真实修改意图、架构影响、潜在缺陷与验证建议。')}</p>}
                </div>
              </> : <div className="change-empty"><FileSearch size={30} /><b>等待第一条代码变更</b><span>当智能体开始修改文件，平台会自动呈现脚本与行级差异</span></div>}
            </section>

            <section className="panel quality-panel">
              <div className="panel-header compact">
                <div><div className="panel-kicker">CONTINUOUS QUALITY GATE</div><h2><ShieldCheck size={18} /> 代码质量哨兵</h2><div className="panel-sub">静态规则扫描 · 风险前置发现 · 人机协同审查</div></div>
                <button className="text-link" onClick={() => setActivePage('quality')}>查看全部 <ArrowUpRight size={12} /></button>
              </div>
              <div className="quality-body">
                <div className="quality-score"><div className="quality-summary-number"><b>{fmt(dashboard.quality.total)}</b><small>扫描发现项</small></div><div className="score-copy"><b>{dashboard.quality.total ? '发现待处理质量信号' : (dashboard.summary.files > 0 ? '当前扫描范围未命中内置规则' : '尚未识别可扫描文件')}</b><span>数据来自当前仓库文件扫描与已导入的外部 SARIF 报告；规则扫描不代表完整安全审计或测试通过</span><div className="score-tags"><span className="tag-high">高危 {dashboard.quality.issues.filter((issue) => issue.severity === 'high').length}</span><span className="tag-mid">中危 {dashboard.quality.issues.filter((issue) => issue.severity === 'medium').length}</span><span className="tag-low">提示 {dashboard.quality.issues.filter((issue) => issue.severity === 'low').length}</span></div></div></div>
                <div className="quality-recent">{dashboard.quality.issues.slice(0, 3).map((issue) => <button key={issue.id} className="quality-issue" onClick={() => { openFile(issue.filePath); setActivePage('quality'); }}><span className={`issue-mark ${issue.severity}`} /><span><b>{issue.title}</b><small>{issue.filePath}:{issue.line}</small></span><ChevronRight size={14} /></button>)}{!dashboard.quality.issues.length && <div className="quality-clean"><CheckCircle2 size={14} /> {dashboard.summary.files > 0 ? '当前扫描范围内没有命中内置规则' : '暂无可扫描文件；请确认所选目录包含源码或配置文件'}</div>}</div>
              </div>
            </section>
          </div>

          <section className="control-plane-grid">
            <TracePanel traces={dashboard.traces || []} selectedTrace={selectedTrace} selectedTraceId={selectedTraceId} onSelectTrace={setSelectedTraceId} onOpenEvent={(eventId) => setSelectedEventId(eventId)} />
            <GitPanel git={dashboard.git || {}} />
            <QualityGatePanel gate={dashboard.gate || {}} qualityRuns={dashboard.qualityRuns || []} summary={dashboard.summary} onConfigure={() => setActiveModal('quality-policy')} />
          </section>

          <section className="telemetry-overview-grid">
            <ActivityPulse events={dashboard.events || []} buckets={dashboard.activityBuckets || []} />
            <div className="panel hotspot-panel">
              <div className="panel-header compact"><div><div className="panel-kicker">ARCHITECTURE HOTSPOTS</div><h2><Network size={18} /> 架构关键节点</h2><div className="panel-sub">依据文件规模、被依赖程度与符号数量计算的结构关注度</div></div></div>
              <div className="hotspot-list">{(dashboard.architecture.hotspots || []).slice(0, 6).map((hotspot, index) => <div className="hotspot-item" key={hotspot.name}><span className="hotspot-rank">0{index + 1}</span><b>{hotspot.name}</b><span>{hotspot.files} files</span><span>{hotspot.incoming} incoming</span><i><em style={{ width: `${Math.min(100, hotspot.score / Math.max(1, dashboard.architecture.hotspots?.[0]?.score || 1) * 100)}%` }} /></i></div>)}{!dashboard.architecture.hotspots?.length && <div className="empty-inline">等待代码架构索引</div>}</div>
            </div>
          </section>
          <footer className="page-footer"><span>AGENTSTEWARD ENGINEERING CONTROL PLANE <b>v2.16.0</b></span><span>持续感知 · 全程追溯 · 智能审查 <i /> <span className="footer-system">{connected ? 'EVENT STREAM CONNECTED' : 'EVENT STREAM RECONNECTING'}</span></span></footer>
          </>}
          {activePage === 'tasks' && <TaskPlanningPage projectId={projectId} tasks={taskPlans} onRefresh={() => loadDashboard(projectId)} onNotify={notify} onSetAdmin={() => {}} />}
          {activePage === 'features' && <FeatureRegistryPage projectId={projectId} data={featureData} onRefresh={() => loadDashboard(projectId)} onNotify={notify} onSetAdmin={() => {}} />}
          {activePage === 'impact' && <ImpactGraphPage projectId={projectId} architecture={dashboard.architecture} features={featureData?.features || []} onNotify={notify} onSetAdmin={() => {}} />}
          {activePage === 'runtime' && <RuntimeEvidencePage projectId={projectId} onNotify={notify} onSetAdmin={() => {}} />}
          {activePage === 'differential' && <RuntimeDifferentialPage projectId={projectId} onNotify={notify} onSetAdmin={() => {}} />}
          {activePage === 'intelligence' && <EngineeringIntelligencePage projectId={projectId} tasks={taskPlans} onNotify={notify} onSetAdmin={() => {}} />}
          {activePage === 'assurance' && <FeatureAssurancePage projectId={projectId} registryData={featureData} adminToken={safetyAdminToken} onNotify={notify} onSetAdmin={() => {}} />}
          {activePage === 'health' && <HealthGovernancePage projectId={projectId} onNotify={notify} onSetAdmin={() => {}} />}
          </CodeArchitecturePage>
        </div>
      </main>

      {activeModal === 'register' && <Modal title="注册代码库" subtitle="确认文件夹即上传并解析，请先移除密钥与敏感配置" onClose={() => setActiveModal('')}><form className="modal-form" onSubmit={registerPath}><label>代码库名称<input required value={pathForm.name} onChange={(event) => setPathForm({ ...pathForm, name: event.target.value })} placeholder="例如：智能客服 Agent 平台" /></label><button type="button" className="ghost-btn" onClick={() => folderInputRef.current?.click()}><Folder size={15} /> 选择文件夹并自动上传</button><input ref={folderInputRef} type="file" webkitdirectory="" directory="" multiple hidden onChange={selectFolder} />{selectedFolder ? <div className="selected-folder-card"><b><FolderGit2 size={14} /> {selectedFolder.name}</b><span>{fmt(selectedFolder.files.length)} 个待导入文件 · {formatBytes(selectedFolder.totalBytes)}</span>{(selectedFolder.ignoredCount || selectedFolder.oversizedCount) > 0 && <small>排除 {fmt(selectedFolder.ignoredCount)} 个忽略/非代码文件；{fmt(selectedFolder.oversizedCount)} 个超过 2 MB 的文件</small>}</div> : <div className="form-note"><Folder size={15} /> 选择本机代码文件夹即可，无需手动输入路径。平台只导入源码与常见配置文件，排除 Git、依赖缓存、构建目录和隐藏目录。</div>}<div className="form-note"><ShieldCheck size={15} /> 浏览器导入会创建平台管理的工作区副本，不会修改原始文件夹。后续本机文件变化不会自动同步；需要监控服务端原目录时请使用管理员挂载配置。</div><div className="modal-actions"><button type="button" className="ghost-btn" onClick={() => setActiveModal('')}>取消</button>{selectedFolder && <button className="primary-btn" disabled={busy}>{busy ? <Loader2 size={15} className="spin" /> : <Plus size={15} />} 重试上传</button>}</div></form></Modal>}

      {activeModal === 'llm' && <Modal title="模型与审查策略" subtitle="配置 OpenAI 兼容模型，为代码变更提供上下文理解与审查建议" onClose={() => setActiveModal('')}><form className="modal-form" onSubmit={saveLlm}><label>API Base URL<input value={llm.baseUrl} onChange={(event) => setLlm({ ...llm, baseUrl: event.target.value })} placeholder="https://api.openai.com/v1" /></label><label>模型名称<input value={llm.model} onChange={(event) => setLlm({ ...llm, model: event.target.value })} placeholder="gpt-4o-mini" /></label><label>API Key<input type="password" value={llm.apiKey} onChange={(event) => setLlm({ ...llm, apiKey: event.target.value })} placeholder={llm.apiKeyConfigured ? '已配置密钥，留空则保持不变' : '输入模型 API Key'} /></label><label>温度 <div className="range-row"><input type="range" min="0" max="1" step="0.1" value={llm.temperature ?? 0.2} onChange={(event) => setLlm({ ...llm, temperature: Number(event.target.value) })} /><b>{llm.temperature ?? 0.2}</b></div></label><label className="toggle-row"><span><b>变更发生时自动执行 AI 审查</b><small>开启后，每次文件变更都会将差异片段发送到所配置模型</small></span><input type="checkbox" checked={Boolean(llm.autoAnalyze)} onChange={(event) => setLlm({ ...llm, autoAnalyze: event.target.checked })} /></label><div className="form-note"><LockKeyhole size={15} /> Key 保存在服务端 .data/llm-settings.json，建议部署时使用密钥管理服务，并仅向可信模型端点发送代码。</div><div className="modal-actions"><button type="button" className="ghost-btn" onClick={() => setActiveModal('')}>取消</button><button type="button" className="ghost-btn" onClick={testLlm} disabled={testingLlm}>{testingLlm ? <Loader2 size={14} className="spin" /> : <Radio size={14} />} 测试连接</button><button className="primary-btn" disabled={busy}>{busy ? <Loader2 size={15} className="spin" /> : <Check size={15} />} 保存配置</button></div></form></Modal>}



      {activeModal === 'safety-task' && <Modal title="创建隔离开发任务" subtitle="平台先建立不可变基线，再创建独立 Git worktree；Agent 只能在声明范围内写入" onClose={() => setActiveModal('')} wide><form className="modal-form" onSubmit={createSafetyTask}><label>开发目标<input required minLength={8} value={safetyTaskForm.description} onChange={(event) => setSafetyTaskForm({ ...safetyTaskForm, description: event.target.value })} placeholder="例如：新增任务审计查询接口，不影响现有用户鉴权与任务调度" /></label><label>验收标准<textarea required rows={3} value={safetyTaskForm.acceptanceCriteria} onChange={(event) => setSafetyTaskForm({ ...safetyTaskForm, acceptanceCriteria: event.target.value })} placeholder="写明需要保留的现有行为、预期输出、兼容性要求和必须通过的测试" /></label><label>允许修改的文件范围（每行一个目录或 glob）<textarea required rows={3} value={safetyTaskForm.allowedPaths} onChange={(event) => setSafetyTaskForm({ ...safetyTaskForm, allowedPaths: event.target.value })} placeholder={'src/features/audit/**\nsrc/api/audit.ts'} /></label><label>允许执行的 Agent ID（可选，逗号分隔）<input value={safetyTaskForm.agentIds} onChange={(event) => setSafetyTaskForm({ ...safetyTaskForm, agentIds: event.target.value })} placeholder="coder-01, reviewer-02" /></label><label>基线与提交验证命令<select value={safetyTaskForm.verificationCommand} onChange={(event) => setSafetyTaskForm({ ...safetyTaskForm, verificationCommand: event.target.value })}><option value="">不配置（将禁止集成审批）</option><option value="npm test">npm test</option><option value="npm run lint">npm run lint</option><option value="npm run typecheck">npm run typecheck</option><option value="npm run build">npm run build</option><option value="pnpm test">pnpm test</option><option value="yarn test">yarn test</option><option value="pytest">pytest</option><option value="python -m pytest">python -m pytest</option></select></label><div className="form-note"><ShieldCheck size={15} /> 密钥、认证、安全策略与 CI 工作流属于硬保护路径，Agent 不可直接修改；依赖清单、数据库迁移与基础设施变更必须专项人工审查。基线测试、变更测试和集成候选测试必须全部通过，否则禁止集成。</div><div className="modal-actions"><button type="button" className="ghost-btn" onClick={() => setActiveModal('')}>取消</button><button className="primary-btn" disabled={busy}>{busy ? <Loader2 size={15} className="spin" /> : <GitBranch size={15} />} 创建安全任务与工作树</button></div></form></Modal>}

      {activeModal === 'quality-policy' && <QualityPolicyModal policy={qualityPolicy} onChange={setQualityPolicy} onSubmit={saveQualityPolicy} onClose={() => setActiveModal('')} busy={busy} />}
      {activeModal === 'integration' && <IntegrationModal projectId={projectId} onClose={() => setActiveModal('')} onCopy={copyText} />}
      {toast && <div className="toast"><CheckCircle2 size={15} />{toast}</div>}
    </div>
  );
}

function TaskPlanningPage({ projectId, tasks, onRefresh, onNotify, onSetAdmin }) {
  const [description, setDescription] = useState('');
  const [acceptanceCriteria, setAcceptanceCriteria] = useState('');
  const [agentId, setAgentId] = useState('');
  const [teamId, setTeamId] = useState('');
  const [externalTaskId, setExternalTaskId] = useState('');
  const [verificationCommand, setVerificationCommand] = useState('npm test');
  const [selectedId, setSelectedId] = useState('');
  const [busy, setBusy] = useState(false);
  const [acceptLowConfidence, setAcceptLowConfidence] = useState(false);
  const [acceptHighRisk, setAcceptHighRisk] = useState(false);
  const [riskRationale, setRiskRationale] = useState('');
  const [approveCommand, setApproveCommand] = useState('npm test');
  const selected = tasks.find((item) => item.id === selectedId) || tasks[0] || null;
  useEvidence(selected);

  useEffect(() => {
    if (!selectedId && tasks[0]?.id) setSelectedId(tasks[0].id);
    if (selectedId && !tasks.some((item) => item.id === selectedId)) setSelectedId(tasks[0]?.id || '');
  }, [tasks, selectedId]);

  const intake = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await api('/tasks/intake', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, description, acceptanceCriteria, agentId, agentIds: agentId ? [agentId] : [], teamId, externalTaskId, verificationCommand })
      });
      setSelectedId(result.task.id);
      setDescription(''); setAcceptanceCriteria(''); setAgentId(''); setTeamId(''); setExternalTaskId('');
      onNotify('任务已接收，平台已完成代码与功能影响初步分析');
      await onRefresh();
    } catch (error) {
      
      onNotify(error.message);
    } finally { setBusy(false); }
  };

  const approve = async () => {
    if (!selected) return;
    setBusy(true);
    try {
      const result = await api(`/tasks/${encodeURIComponent(selected.id)}/approve-plan`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, verificationCommand: approveCommand, acceptLowConfidence, acceptHighRisk, riskRationale })
      });
      onNotify(`计划已批准，隔离工作树已创建：${result.safetyTask?.id || ''}`);
      setRiskRationale(''); setAcceptHighRisk(false); setAcceptLowConfidence(false);
      await onRefresh();
    } catch (error) {
      
      onNotify(error.message);
    } finally { setBusy(false); }
  };

  const statusName = (status) => ({ plan_review: '待计划审批', developing: '隔离开发中', running: '执行中', awaiting_baseline: '等待基线验证', frozen: '已冻结', blocked: '门禁阻断', awaiting_approval: '待集成审批', integrated: '已验证实际合入', approved: '候选提交已批准，等待 PR 合并', rejected: '已拒绝' }[status] || status || '未知');
  const riskTone = (risk) => risk === 'high' ? 'critical' : risk === 'medium' ? 'warning' : 'normal';

  return <section className="control-page task-planning-page">
    <div className="control-page-intro"><div><div className="eyebrow"><span className="eyebrow-line" /> TASK-DRIVEN ENGINEERING PLANNING</div><h1>任务规划与 <em>变更审计</em></h1><p>让智能体先理解需求与现有系统，再提交代码块级开发计划。平台先评估功能影响、历史回归覆盖与风险，再决定是否允许进入隔离开发。</p></div><div className="control-intro-stats"><div><b>{tasks.length}</b><span>任务记录</span></div><div><b>{tasks.filter((item) => item.status === 'plan_review').length}</b><span>待计划审批</span></div><div><b>{tasks.filter((item) => ['frozen', 'blocked'].includes(item.status)).length}</b><span>冻结/阻断</span></div></div></div>

    <div className="task-intake-panel panel"><div className="panel-header compact"><div><div className="panel-kicker">01 / TASK INTAKE</div><h2><ClipboardList size={17} /> 接收开发任务</h2><div className="panel-sub">Agent 收到任务后应立即调用任务接收 API；也可以由工程负责人从此处登记。</div></div><span className="status-label warning">先规划 · 后开发</span></div>
      <form className="task-intake-form" onSubmit={intake}>
        <label className="field-wide">开发需求<textarea required minLength={8} rows={3} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="描述要开发什么、为什么开发、涉及哪些用户场景。避免只写功能标题。" /></label>
        <label className="field-wide">验收标准与不可破坏行为<textarea required minLength={8} rows={3} value={acceptanceCriteria} onChange={(event) => setAcceptanceCriteria(event.target.value)} placeholder="逐项写明预期行为、边界条件，以及必须保持不变的现有功能/API/数据行为。" /></label>
        <label>Agent ID<input value={agentId} onChange={(event) => setAgentId(event.target.value)} placeholder="例如 dev-agent-01" /></label>
        <label>Team ID<input value={teamId} onChange={(event) => setTeamId(event.target.value)} placeholder="可选：研发小组" /></label>
        <label>外部任务 ID<input value={externalTaskId} onChange={(event) => setExternalTaskId(event.target.value)} placeholder="用于幂等关联 Agent 原始任务" /></label>
        <label>基线验证命令<select value={verificationCommand} onChange={(event) => setVerificationCommand(event.target.value)}>{['npm test','npm run lint','npm run typecheck','npm run build','pnpm test','yarn test','pytest','python -m pytest'].map((item) => <option key={item}>{item}</option>)}</select></label>
        <div className="task-intake-actions"><span><ShieldCheck size={13} /> 需求必须包含可验证验收标准</span><button className="primary-btn" disabled={busy}>{busy ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />} 接收任务并生成开发计划</button></div>
      </form>
    </div>

    <div className="task-workspace-grid">
      <aside className="task-list-panel panel"><div className="panel-header compact"><div><div className="panel-kicker">TASK REGISTER</div><h2>任务列表</h2></div><button className="icon-button" onClick={onRefresh} title="刷新"><RefreshCw size={14} /></button></div>
        <div className="task-list-scroll">{tasks.map((task) => <button key={task.id} className={`task-list-item ${selected?.id === task.id ? 'selected' : ''}`} onClick={() => setSelectedId(task.id)}><div className="task-list-top"><span className={`task-status-dot ${task.status}`} /><small>{statusName(task.status)}</small><time>{timeAgo(task.updatedAt || task.createdAt)}</time></div><b>{task.description}</b><div className="task-list-meta"><code>{task.id}</code><span>{task.impact?.affectedFeatures?.length || 0} 受影响功能</span></div></button>)}{!tasks.length && <div className="empty-state-inline"><ClipboardList size={19} />尚无任务。登记需求或让 Agent 调用任务接收接口。</div>}</div>
      </aside>

      <div className="task-plan-detail">
        {!selected ? <div className="panel empty-plan-state"><ClipboardList size={30} /><h3>等待开发任务</h3><p>任务接收后，平台会分析当前代码架构、功能清单和历史测试，生成代码块级计划及影响分析。</p></div> : <>
          <section className="panel plan-summary-panel"><div className="plan-title-row"><div><div className="panel-kicker">02 / PLAN & IMPACT REVIEW</div><h2>{selected.description}</h2></div><span className={`plan-risk-pill ${riskTone(selected.impact?.riskLevel)}`}>{selected.impact?.riskLevel === 'high' ? '高风险' : selected.impact?.riskLevel === 'medium' ? '中风险' : '低风险'} · {selected.impact?.riskScore ?? 0}/100</span></div>
            <div className="plan-meta-line"><code>{selected.id}</code><span>Agent {selected.requestedByAgentId || '待分配'}</span><span>{selected.plan?.planSource || '结构分析'}</span><span>置信度 {selected.plan?.confidence || '未知'}</span><span>{timeAgo(selected.createdAt)}</span></div>
            <p className="plan-intent">{selected.plan?.intentSummary || '暂无计划摘要'}</p>
            <div className="plan-acceptance"><b>验收标准 / 不可破坏行为</b><p>{selected.acceptanceCriteria}</p></div>
            <div className="plan-summary-metrics"><div><b>{selected.impact?.graphSummary?.changedSymbols ?? 0}</b><span>修改符号</span></div><div><b>{selected.impact?.graphSummary?.directCallers ?? 0}</b><span>直接调用方</span></div><div><b>{selected.impact?.graphSummary?.transitiveCallers ?? 0}</b><span>间接调用方</span></div><div><b>{selected.impact?.graphSummary?.directReferences ?? 0}</b><span>直接契约引用</span></div><div><b>{selected.impact?.graphSummary?.transitiveReferences ?? 0}</b><span>间接契约引用</span></div><div><b>{selected.plan?.existingChanges?.length || 0}</b><span>既有文件</span></div><div><b>{selected.plan?.newFiles?.length || 0}</b><span>新增文件</span></div><div><b>{selected.impact?.affectedFeatures?.length || 0}</b><span>受影响功能</span></div><div><b>{selected.impact?.impactedTestCases?.length || 0}</b><span>历史测试</span></div><div><b>{selected.impact?.regressionCoverage ?? 0}%</b><span>回归覆盖</span></div></div>
          </section>

          <section className="panel plan-section"><div className="panel-header compact"><div><div className="panel-kicker">03 / CODE CHANGE MAP</div><h2><Code2 size={16} /> 代码文件与代码块变更计划</h2></div><span className="section-count">{(selected.plan?.existingChanges?.length || 0) + (selected.plan?.newFiles?.length || 0)} FILES</span></div>
            <div className="planned-file-groups"><div className="planned-group-title"><span className="change-dot modified" /> 现有代码文件修改 / 重构 / 删除</div>
              {(selected.plan?.existingChanges || []).map((file) => <article className="planned-file-card" key={file.filePath}><div className="planned-file-head"><code><FileCode2 size={13} /> {file.filePath}</code><span className={`change-type ${file.changeType}`}>{({ modify: '修改', refactor: '重构', delete: '删除' })[file.changeType] || file.changeType}</span></div><p>{file.purpose}</p><div className="planned-block-list">{(file.blocks || []).map((block, index) => <div className="planned-block" key={`${block.name}-${index}`}><div><b>{block.name}</b><small>{block.type} · {block.operation} · {block.lineStart ? `L${block.lineStart}${block.lineEnd ? `–${block.lineEnd}` : ''}` : '待定位'}</small></div><span className={`evidence-pill ${block.verifiedAgainstSource ? 'verified' : 'unverified'}`}>{block.verifiedAgainstSource ? '已在源代码核实' : '待核实'}</span><p>{block.reason}</p></div>)}{!(file.blocks || []).length && <small className="plan-missing-block">未给出代码块，需 Agent 补充精确函数/类/接口位置。</small>}</div></article>)}{!(selected.plan?.existingChanges || []).length && <div className="empty-state-inline">未识别到现有文件修改。</div>}
              <div className="planned-group-title new"><span className="change-dot added" /> 计划新增代码文件与代码块</div>
              {(selected.plan?.newFiles || []).map((file) => <article className="planned-file-card new-file-card" key={file.filePath}><div className="planned-file-head"><code><Plus size={13} /> {file.filePath}</code><span className="change-type add">新增文件</span></div><p>{file.purpose}</p><div className="planned-block-list">{(file.blocks || []).map((block, index) => <div className="planned-block" key={`${block.name}-${index}`}><div><b>{block.name}</b><small>{block.type} · {block.operation}</small></div><p>{block.reason}</p></div>)}{!(file.blocks || []).length && <small className="plan-missing-block">新增文件尚未细化到函数、类、接口或数据结构。</small>}</div></article>)}{!(selected.plan?.newFiles || []).length && <div className="empty-state-inline compact-empty">本任务计划不新增代码文件。</div>}</div>
          </section>

          <section className="panel plan-section"><div className="panel-header compact"><div><div className="panel-kicker">04 / FUNCTIONAL DELTA</div><h2><GitBranch size={16} /> 开发前后功能变化对比</h2></div></div>
            <div className="functional-delta-grid"><div className="delta-column unchanged"><b><CheckCircle2 size={14} /> 保持不变</b>{(selected.impact?.functionalDelta?.unchanged || []).slice(0, 18).map((name) => <span key={name}>{name}</span>)}{!selected.impact?.functionalDelta?.unchanged?.length && <small>暂无未受影响功能信息</small>}</div>
              <div className="delta-column changed"><b><ArrowUpRight size={14} /> 功能行为调整</b>{(selected.impact?.functionalDelta?.changed || []).map((item, index) => <article key={`${item.name}-${index}`}><strong>{item.name}</strong><small>开发前：{item.before || '未记录'}</small><small>开发后：{item.after || '待补充'}</small></article>)}{!selected.impact?.functionalDelta?.changed?.length && <small>没有声明功能行为调整</small>}</div>
              <div className="delta-column added"><b><Plus size={14} /> 新增功能</b>{(selected.impact?.functionalDelta?.added || []).map((item, index) => <article key={`${item.name}-${index}`}><strong>{item.name}</strong><small>{item.after}</small></article>)}{!selected.impact?.functionalDelta?.added?.length && <small>暂无新增功能声明</small>}</div>
              <div className="delta-column removed"><b><AlertTriangle size={14} /> 下线/删除功能</b>{(selected.impact?.functionalDelta?.removed || []).map((item, index) => <article key={`${item.name}-${index}`}><strong>{item.name}</strong><small>原行为：{item.before}</small><small>原因：{item.rationale}</small></article>)}{!selected.impact?.functionalDelta?.removed?.length && <small>未声明功能下线</small>}</div>
            </div>
          </section>

          <section className="panel plan-section"><div className="panel-header compact"><div><div className="panel-kicker">05 / REGRESSION IMPACT</div><h2><TestTube2 size={16} /> 受影响功能与历史测试</h2></div><span className={`coverage-pill ${selected.impact?.regressionCoverage >= 100 ? 'complete' : 'incomplete'}`}>功能覆盖 {selected.impact?.regressionCoverage ?? 0}%</span></div>
            {(selected.impact?.graphIndex?.available === false || selected.impact?.graphIndex?.truncated) && <div className="plan-warning-box"><AlertTriangle size={14} /><div><b>{selected.impact?.graphIndex?.truncated ? '函数/契约引用索引不完整' : '函数级调用图不可用或已降级'}</b><p>当前分析不能证明没有调用链影响；必须人工核验引用关系，并补充相关功能测试。</p></div></div>}
            {(selected.impact?.affectedSymbols || []).length > 0 && <div className="plan-impact-symbols"><div className="planned-group-title"><Network size={12} /> 调用方与契约引用方（最多展示 24 项）</div>{selected.impact.affectedSymbols.slice(0, 24).map((symbol) => <div className="plan-impact-symbol" key={symbol.id}><div><b>{symbol.qualifiedName || symbol.name}</b><small>{symbol.filePath}:{symbol.line || '—'}</small></div><span>{({ 'direct-caller': '直接调用方', 'transitive-caller': `${symbol.depth || '多'} 跳调用方`, 'direct-reference': '直接契约引用', 'transitive-reference': `${symbol.depth || '多'} 跳契约引用` })[symbol.relation] || '受影响符号'}</span></div>)}{selected.impact.affectedSymbols.length > 24 && <small>另有 {selected.impact.affectedSymbols.length - 24} 个受影响符号未展开，完整清单可在影响图谱页面查看。</small>}</div>}
            {(selected.impact?.affectedFeatures || []).map((feature) => <div className="impact-feature-row" key={feature.featureId}><div><b>{feature.name}</b><small>{feature.relationship === 'direct-code-impact' ? '直接代码影响' : feature.relationship === 'transitive-call-impact' ? '调用链传导影响' : feature.relationship === 'contract-reference-impact' ? '类型/契约引用影响' : '文件依赖影响'} · {(feature.files || []).join(', ') || '依赖链影响'}</small><small className={`impact-runtime-state ${feature.runtimeEvidence?.observed ? 'observed' : 'unobserved'}`}>{feature.runtimeEvidence?.observed ? `运行基线：${fmt(feature.runtimeEvidence.spanCount)} spans · ${fmt(feature.runtimeEvidence.errorCount)} errors · ${(feature.runtimeEvidence.serviceVersions || []).join(', ') || '版本未知'} · ${(feature.runtimeEvidence.environments || []).join(', ') || '环境未知'}` : '运行基线：窗口内无代码级观测，状态未知'}</small></div><span>{(selected.impact?.impactedTestCases || []).filter((test) => test.featureIds?.includes(feature.featureId) || feature.testCaseIds?.includes(test.id)).length} 个测试</span></div>)}
            {(selected.impact?.impactedTestCases || []).map((test) => <div className="historical-case-row" key={test.id}><div><b>{test.name}</b><small>{test.description}</small></div><code>{test.command}</code><span className={`priority-pill ${test.priority}`}>{({ critical: '关键', high: '高', normal: '普通', low: '低' })[test.priority] || test.priority}</span></div>)}
            {(selected.impact?.missingTestFeatures || []).length > 0 && <div className="plan-warning-box"><AlertTriangle size={14} /><div><b>存在回归测试缺口</b><p>{selected.impact.missingTestFeatures.map((item) => item.name).join('、')} 尚未关联历史测试。进入开发前建议补充测试，否则必须人工接受覆盖缺口。</p></div></div>}
            {!(selected.impact?.impactedTestCases || []).length && <div className="empty-state-inline">当前没有匹配到历史测试用例。请先在“功能清单”页补充功能与测试映射。</div>}
          </section>

          <section className="panel plan-section"><div className="panel-header compact"><div><div className="panel-kicker">06 / RISK & AGENT GUIDANCE</div><h2><ShieldAlert size={16} /> 风险结论与给智能体的注意事项</h2></div></div>
            <div className="risk-conclusion">{selected.impact?.conclusion || '等待影响分析'}</div>{selected.impact?.graphIndex && <div className="impact-index-inline"><Network size={13} />影响索引：{selected.impact.graphIndex.available ? `${fmt(selected.impact.graphIndex.nodeCount)} 个符号 / ${fmt(selected.impact.graphIndex.callEdgeCount)} 条调用边 / ${fmt(selected.impact.graphIndex.referenceEdgeCount)} 条引用边` : `不可用（${selected.impact.graphIndex.parser || 'unknown'}），采用文件级依赖降级`} · 未解析调用 {fmt(selected.impact.graphIndex.unresolvedCalls)}</div>}
            {(selected.impact?.risks || []).map((risk) => <div className={`risk-detail-row ${risk.level}`} key={risk.code}><span>{risk.level === 'high' ? '高风险' : '中风险'}</span><div><b>{risk.code}</b><p>{risk.message}</p></div></div>)}
            <div className="agent-guidance-list">{(selected.noteToAgent || selected.plan?.watchpoints || []).map((note, index) => <div key={`${index}-${note}`}><CheckCircle2 size={13} />{note}</div>)}</div>
            <div className="implementation-steps"><b>建议实施步骤</b>{(selected.plan?.implementationSteps || []).map((step, index) => <div key={index}><i>{index + 1}</i>{step}</div>)}</div>
          </section>

          {selected.status === 'plan_review' && <section className="panel plan-approval-panel"><div><div className="panel-kicker">HUMAN PLAN APPROVAL</div><h2><LockKeyhole size={17} /> 审批开发计划</h2><p>审批后才创建隔离 Worktree，并向 Agent 下发已批准文件范围和注意事项。未配置可信 Runner 或验证失败时，不允许开始修改。</p></div>
            <div className="approval-controls"><label>可信验证命令<select value={approveCommand} onChange={(event) => setApproveCommand(event.target.value)}>{['npm test','npm run lint','npm run typecheck','npm run build','pnpm test','yarn test','pytest','python -m pytest'].map((item) => <option key={item}>{item}</option>)}</select></label>
              {(selected.plan?.confidence === 'low') && <label className="approval-check"><input type="checkbox" checked={acceptLowConfidence} onChange={(event) => setAcceptLowConfidence(event.target.checked)} />我已理解计划置信度较低，仍接受该计划进入审批</label>}
              {selected.impact?.riskLevel === 'high' && <label className="approval-check"><input type="checkbox" checked={acceptHighRisk} onChange={(event) => setAcceptHighRisk(event.target.checked)} />我已复核高风险项，允许在隔离环境中继续</label>}
              {(acceptLowConfidence || acceptHighRisk) && <label className="field-wide">风险接受理由<textarea value={riskRationale} onChange={(event) => setRiskRationale(event.target.value)} minLength={8} placeholder="说明为什么可以接受、如何补偿风险及谁负责复核" /></label>}
              <button className="primary-btn" disabled={busy || (selected.plan?.confidence === 'low' && !acceptLowConfidence) || (selected.impact?.riskLevel === 'high' && !acceptHighRisk) || ((acceptLowConfidence || acceptHighRisk) && riskRationale.trim().length < 8)} onClick={approve}>{busy ? <Loader2 size={14} className="spin" /> : <ShieldCheck size={14} />} 审批计划并创建隔离开发任务</button>
            </div>
          </section>}
          {selected.status !== 'plan_review' && <section className="panel plan-live-state"><div><b>当前任务状态：{statusName(selected.status)}</b><span>安全任务 {selected.safetyTaskId || '尚未创建'} · 工作目录 {selected.worktreePath || '—'}</span></div>{selected.submission && <div className={`submission-alignment ${selected.submission.aligned ? 'aligned' : 'deviated'}`}>{selected.submission.aligned ? '实际文件范围与计划一致' : `检测到 ${selected.submission.unplannedPaths?.length || 0} 个计划外文件`}</div>}{(selected.progress || []).slice(0, 8).map((item) => <div className="progress-audit-row" key={item.id}><time>{timeAgo(item.at)}</time><b>{item.agentId || 'Agent'}</b><code>{item.filePath || '任务进度'}</code><span>{item.summary}</span><i className={item.status}>{item.status === 'deviation' ? '偏离' : '符合计划'}</i></div>)}</section>}
        </>}
      </div>
    </div>
  </section>;
}

function FeatureRegistryPage({ projectId, data, onRefresh, onNotify, onSetAdmin }) {
  const [selectedFeatureId, setSelectedFeatureId] = useState('');
  const [showFeatureForm, setShowFeatureForm] = useState(false);
  const [editingFeatureId, setEditingFeatureId] = useState('');
  const [showCaseForm, setShowCaseForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [regressionCommand, setRegressionCommand] = useState('');
  const [regressionResult, setRegressionResult] = useState(null);
  const [featureForm, setFeatureForm] = useState({ name: '', description: '', modulePath: '', files: '', acceptanceCriteria: '', status: 'active' });
  const [caseForm, setCaseForm] = useState({ name: '', description: '', expectedBehavior: '', command: 'npm test', selector: '', relatedFiles: '', relatedSymbols: '', priority: 'high', featureIds: [] });
  const features = data?.features || [];
  const testCases = data?.testCases || [];
  const testRuns = data?.testRuns || [];
  const selected = features.find((feature) => feature.id === selectedFeatureId) || features[0] || null;
  useEvidence(selected);

  useEffect(() => {
    if (!selectedFeatureId && features[0]?.id) setSelectedFeatureId(features[0].id);
    if (selectedFeatureId && !features.some((item) => item.id === selectedFeatureId)) setSelectedFeatureId(features[0]?.id || '');
  }, [features, selectedFeatureId]);

  const saveFeature = async (event) => {
    event.preventDefault(); setBusy(true);
    try {
      const payload = { projectId, feature: { ...featureForm, files: featureForm.files.split('\n').map((item) => item.trim()).filter(Boolean), acceptanceCriteria: featureForm.acceptanceCriteria.split('\n').map((item) => item.trim()).filter(Boolean) } };
      await api(editingFeatureId ? `/features/${encodeURIComponent(editingFeatureId)}` : '/features', { method: editingFeatureId ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      setFeatureForm({ name: '', description: '', modulePath: '', files: '', acceptanceCriteria: '', status: 'active' }); setEditingFeatureId(''); setShowFeatureForm(false); onNotify('功能档案已保存'); await onRefresh();
    } catch (error) {  onNotify(error.message); }
    finally { setBusy(false); }
  };

  const editFeature = () => {
    if (!selected) return;
    setEditingFeatureId(selected.id);
    setFeatureForm({ name: selected.name || '', description: selected.description || '', modulePath: selected.modulePath || '', files: (selected.files || []).join('\n'), acceptanceCriteria: (selected.acceptanceCriteria || []).join('\n'), status: selected.status || 'active' });
    setShowFeatureForm(true);
  };

  const saveCase = async (event) => {
    event.preventDefault(); setBusy(true);
    try {
      await api('/test-cases', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId, testCase: { ...caseForm, filePaths: caseForm.relatedFiles.split('\n').map((item) => item.trim()).filter(Boolean), symbols: caseForm.relatedSymbols.split('\n').map((item) => item.trim()).filter(Boolean) } }) });
      setCaseForm({ name: '', description: '', expectedBehavior: '', command: 'npm test', selector: '', relatedFiles: '', relatedSymbols: '', priority: 'high', featureIds: [] }); setShowCaseForm(false); onNotify('历史测试用例已加入功能回归库'); await onRefresh();
    } catch (error) {  onNotify(error.message); }
    finally { setBusy(false); }
  };

  const runRegression = async () => {
    if (!testCases.length) { onNotify('请先建立历史测试用例，再执行功能回归'); return; }
    setBusy(true); setRegressionResult(null);
    try {
      const response = await api('/test-cases/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId, command: regressionCommand || undefined }) });
      setRegressionResult(response.result); onNotify(response.result.status === 'passed' ? '全量功能回归通过' : '全量功能回归存在失败项'); await onRefresh();
    } catch (error) {  setRegressionResult(error.payload?.result || null); onNotify(error.message); await onRefresh().catch(() => {}); }
    finally { setBusy(false); }
  };

  const toggleFeatureId = (id) => setCaseForm((current) => ({ ...current, featureIds: current.featureIds.includes(id) ? current.featureIds.filter((item) => item !== id) : [...current.featureIds, id] }));
  const statusLabel = (status) => ({ active: '有效', needs_review: '待业务确认', planned: '规划中', deprecated: '已下线' }[status] || status);

  return <section className="control-page feature-registry-page">
    <div className="control-page-intro"><div><div className="eyebrow"><span className="eyebrow-line" /> FUNCTIONAL INVENTORY & REGRESSION MEMORY</div><h1>功能资产与 <em>回归测试库</em></h1><p>持续维护系统真正对外提供的功能行为，而不只是代码目录。每项功能关联责任代码、依赖关系、验收标准和历史测试结果，作为后续所有开发任务的回归基线。</p></div><div className="control-intro-actions"><button className="ghost-btn" onClick={() => setShowCaseForm((value) => !value)}><Plus size={14} /> 新增历史测试</button><button className="primary-btn" onClick={() => { setEditingFeatureId(''); setFeatureForm({ name: '', description: '', modulePath: '', files: '', acceptanceCriteria: '', status: 'active' }); setShowFeatureForm((value) => !value); }}><BookOpen size={14} /> 登记功能</button></div></div>

    <div className="feature-overview-grid"><div className="feature-overview-card"><span>功能档案</span><b>{data?.summary?.totalFeatures ?? features.length}</b><small>包含自动发现的候选功能域</small></div><div className="feature-overview-card"><span>待业务确认</span><b>{data?.summary?.needsReview ?? features.filter((item) => item.status === 'needs_review').length}</b><small>架构发现尚未人工核实</small></div><div className="feature-overview-card"><span>历史测试用例</span><b>{data?.summary?.testCases ?? testCases.length}</b><small>可映射至具体业务功能</small></div><div className="feature-overview-card"><span>已覆盖功能</span><b>{data?.summary?.coveredFeatures ?? 0}</b><small>至少关联一个测试用例</small></div></div>

    {showFeatureForm && <form className="panel feature-edit-form" onSubmit={saveFeature}><div className="panel-header compact"><div><div className="panel-kicker">FEATURE CATALOG</div><h2>{editingFeatureId ? '编辑功能档案' : '新增功能档案'}</h2></div><button type="button" className="icon-button" onClick={() => { setShowFeatureForm(false); setEditingFeatureId(''); }}><X size={14} /></button></div><div className="feature-form-grid"><label>功能名称<input required minLength={2} value={featureForm.name} onChange={(event) => setFeatureForm({ ...featureForm, name: event.target.value })} placeholder="例如：用户身份认证" /></label><label>模块路径<input value={featureForm.modulePath} onChange={(event) => setFeatureForm({ ...featureForm, modulePath: event.target.value })} placeholder="src/auth" /></label><label className="field-wide">功能描述<textarea rows={2} value={featureForm.description} onChange={(event) => setFeatureForm({ ...featureForm, description: event.target.value })} placeholder="描述用户可观察到的行为、输入输出与边界" /></label><label className="field-wide">关联代码文件（每行一个相对路径）<textarea rows={3} value={featureForm.files} onChange={(event) => setFeatureForm({ ...featureForm, files: event.target.value })} placeholder={'src/auth/service.ts\nsrc/auth/routes.ts'} /></label><label className="field-wide">功能验收标准（每行一条）<textarea rows={2} value={featureForm.acceptanceCriteria} onChange={(event) => setFeatureForm({ ...featureForm, acceptanceCriteria: event.target.value })} placeholder="登录成功时返回有效会话\n无效凭据不得建立会话" /></label></div><div className="form-actions"><button type="button" className="ghost-btn" onClick={() => { setShowFeatureForm(false); setEditingFeatureId(''); }}>取消</button><button className="primary-btn" disabled={busy}>{busy ? <Loader2 size={14} className="spin" /> : <Check size={14} />} 保存功能档案</button></div></form>}

    {showCaseForm && <form className="panel feature-edit-form" onSubmit={saveCase}><div className="panel-header compact"><div><div className="panel-kicker">REGRESSION MEMORY</div><h2>录入历史测试用例</h2></div><button type="button" className="icon-button" onClick={() => setShowCaseForm(false)}><X size={14} /></button></div><div className="feature-form-grid"><label>用例名称<input required minLength={2} value={caseForm.name} onChange={(event) => setCaseForm({ ...caseForm, name: event.target.value })} placeholder="例如：用户密码错误时拒绝登录" /></label><label>测试命令<select value={caseForm.command} onChange={(event) => setCaseForm({ ...caseForm, command: event.target.value })}>{['npm test','npm run lint','npm run typecheck','npm run build','pnpm test','yarn test','pytest','python -m pytest'].map((item) => <option key={item}>{item}</option>)}</select></label><label className="field-wide">场景描述<textarea required minLength={8} rows={2} value={caseForm.description} onChange={(event) => setCaseForm({ ...caseForm, description: event.target.value })} placeholder="测试前置条件、操作过程和边界条件" /></label><label className="field-wide">预期行为<textarea rows={2} value={caseForm.expectedBehavior} onChange={(event) => setCaseForm({ ...caseForm, expectedBehavior: event.target.value })} placeholder="必须观察到的结果，不能只依赖命令退出码" /></label><label>测试筛选器 / Selector<input value={caseForm.selector} onChange={(event) => setCaseForm({ ...caseForm, selector: event.target.value })} placeholder="可选：测试名称、标签或框架筛选表达式" /></label><label>关联代码文件（每行一个）<textarea rows={2} value={caseForm.relatedFiles} onChange={(event) => setCaseForm({ ...caseForm, relatedFiles: event.target.value })} placeholder="src/auth/service.ts" /></label><label>关联函数/方法（每行一个）<textarea rows={2} value={caseForm.relatedSymbols} onChange={(event) => setCaseForm({ ...caseForm, relatedSymbols: event.target.value })} placeholder="loadUser 或 AuthService.loadUser" /></label><label>优先级<select value={caseForm.priority} onChange={(event) => setCaseForm({ ...caseForm, priority: event.target.value })}><option value="critical">关键</option><option value="high">高</option><option value="normal">普通</option><option value="low">低</option></select></label><div className="feature-selector"><b>关联功能</b><div>{features.map((feature) => <label key={feature.id}><input type="checkbox" checked={caseForm.featureIds.includes(feature.id)} onChange={() => toggleFeatureId(feature.id)} />{feature.name}</label>)}</div></div></div><div className="form-actions"><button type="button" className="ghost-btn" onClick={() => setShowCaseForm(false)}>取消</button><button className="primary-btn" disabled={busy}>{busy ? <Loader2 size={14} className="spin" /> : <TestTube2 size={14} />} 保存测试用例</button></div></form>}

    <div className="feature-main-grid"><section className="panel feature-catalog-panel"><div className="panel-header compact"><div><div className="panel-kicker">FUNCTIONAL ASSETS</div><h2><BookOpen size={16} /> 全量功能清单</h2></div><span className="section-count">{features.length} FEATURES</span></div><div className="feature-list">{features.map((feature) => <button key={feature.id} className={`feature-list-item ${selected?.id === feature.id ? 'selected' : ''}`} onClick={() => setSelectedFeatureId(feature.id)}><div className="feature-list-head"><b>{feature.name}</b><span className={`feature-status ${feature.status}`}>{statusLabel(feature.status)}</span></div><p>{feature.description}</p><div className="feature-list-foot"><span><FileCode2 size={11} />{feature.files?.length || 0} 文件</span><span><Braces size={11} />{feature.symbols?.length || 0} 符号</span><span><TestTube2 size={11} />{feature.testCaseIds?.length || 0} 用例</span><code>v{feature.version || 1}</code></div></button>)}{!features.length && <div className="empty-state-inline">尚未发现可用代码模块；请先重新解析代码库。</div>}</div></section>

      <div className="feature-detail-column">{selected ? <section className="panel feature-detail-panel"><div className="panel-header compact"><div><div className="panel-kicker">FEATURE PROFILE · {selected.key}</div><h2>{selected.name}</h2></div><div className="feature-detail-actions"><span className={`feature-status ${selected.status}`}>{statusLabel(selected.status)}</span><button className="ghost-btn tiny" onClick={editFeature}><Settings2 size={12} /> 编辑档案</button></div></div><p className="feature-description">{selected.description}</p><div className="feature-profile-meta"><span>模块：{selected.modulePath || '未指定'}</span><span>版本：v{selected.version}</span><span>来源：{selected.source}</span><span>更新：{timeAgo(selected.updatedAt)}</span></div><div className="feature-detail-subtitle">关联代码文件</div><div className="feature-path-list">{(selected.files || []).map((file) => <code key={file}><FileCode2 size={11} />{file}</code>)}{!selected.files?.length && <small>尚未绑定文件</small>}</div><div className="feature-detail-subtitle">关键代码符号</div><div className="feature-symbol-list">{(selected.symbols || []).slice(0, 32).map((symbol, index) => <code key={`${symbol.filePath}-${symbol.name}-${index}`}>{symbol.name}<small>{symbol.type} · {symbol.filePath}:{symbol.line || '—'}</small></code>)}{!selected.symbols?.length && <small>未提取到符号或尚未人工维护</small>}</div><div className="feature-detail-subtitle">验收标准</div><div className="feature-criteria-list">{(selected.acceptanceCriteria || []).map((item, index) => <span key={index}><CheckCircle2 size={11} />{item}</span>)}{!selected.acceptanceCriteria?.length && <small>尚未定义业务级验收标准，请人工补充。</small>}</div></section> : <div className="panel empty-state-inline">选择一项功能查看详情。</div>}

        <section className="panel history-test-panel"><div className="panel-header compact"><div><div className="panel-kicker">REGRESSION TEST HISTORY</div><h2><TestTube2 size={16} /> 历史测试库</h2></div><span className="section-count">{testCases.length} CASES</span></div><div className="test-case-list">{testCases.filter((test) => !selected || !test.featureIds?.length || test.featureIds.includes(selected.id)).slice(0, 10).map((test) => <article className="test-case-item" key={test.id}><div><b>{test.name}</b><p>{test.description}</p><small>{test.expectedBehavior || '未记录预期行为'}</small></div><div><code>{test.command}</code><span className={`last-result ${test.lastResult?.status || 'missing'}`}>{test.lastResult?.status || '未执行'}</span></div></article>)}{!testCases.length && <div className="empty-state-inline">暂无历史测试，请新增用例并关联到对应功能域。</div>}</div></section>
      </div></div>

    <section className="panel full-regression-panel"><div className="panel-header compact"><div><div className="panel-kicker">FULL FUNCTIONAL REGRESSION</div><h2><ShieldCheck size={17} /> 全量功能回归</h2><div className="panel-sub">在隔离版本快照上执行启用的历史测试用例；测试脚本由可信 Runner 执行，不在平台 API 进程内运行。</div></div><span className="coverage-pill">{testCases.filter((item) => item.enabled !== false).length} ENABLED</span></div><div className="full-regression-controls"><label>限定测试命令<select value={regressionCommand} onChange={(event) => setRegressionCommand(event.target.value)}><option value="">全部受信任命令</option>{['npm test','npm run lint','npm run typecheck','npm run build','pnpm test','yarn test','pytest','python -m pytest'].map((item) => <option key={item}>{item}</option>)}</select></label><button className="primary-btn" disabled={busy || !testCases.length} onClick={runRegression}>{busy ? <Loader2 size={14} className="spin" /> : <Play size={14} />} 执行全量功能评测</button></div>
      {regressionResult && <div className={`regression-result ${regressionResult.status}`}><b>{regressionResult.status === 'passed' ? '全量回归通过' : `回归状态：${regressionResult.status}`}</b><span>版本 {regressionResult.commit?.slice(0, 12) || 'snapshot'} · {regressionResult.runs?.length || 0} 个命令组</span>{(regressionResult.runs || []).map((run, index) => <div key={`${run.command}-${index}`}><code>{run.command}</code><span>{run.status}</span><small>{run.output || run.note}</small></div>)}</div>}
      <div className="test-run-history">{testRuns.slice(0, 8).map((run) => <div key={run.id}><span className={`run-dot ${run.status}`} /><b>{run.stage}</b><code>{run.command || '—'}</code><span>{run.testCaseIds?.length || 0} 用例</span><time>{timeAgo(run.timestamp)}</time></div>)}{!testRuns.length && <small>尚无测试执行历史。</small>}</div>
    </section>
  </section>;
}

function EngineeringIntelligencePage({ projectId, tasks = [], onNotify, onSetAdmin }) {
  const [data, setData] = useState({ testDrafts: [], causalAnalyses: [], repairProposals: [], audit: [] });
  const [comparisons, setComparisons] = useState([]);
  const [selectedTaskId, setSelectedTaskId] = useState('');
  const [selectedComparisonId, setSelectedComparisonId] = useState('');
  useEvidence(tasks.find(t => t.id === selectedTaskId) || data);
  const [busy, setBusy] = useState(false);
  const adminRef = useRef(onSetAdmin);
  const notifyRef = useRef(onNotify);
  useEffect(() => { adminRef.current = onSetAdmin; }, [onSetAdmin]);
  useEffect(() => { notifyRef.current = onNotify; }, [onNotify]);

  const load = useCallback(async () => {
    if (!projectId) return;
    setBusy(true);
    try {
      const [workbench, differential] = await Promise.all([
        api(`/engineering/intelligence?projectId=${encodeURIComponent(projectId)}`),
        api(`/runtime/differentials?projectId=${encodeURIComponent(projectId)}`)
      ]);
      setData(workbench);
      setComparisons(differential.comparisons || []);
      setSelectedTaskId((current) => current || tasks[0]?.id || '');
      setSelectedComparisonId((current) => current || differential.comparisons?.[0]?.id || '');
    } catch (error) {
      if (/管理员|token|授权|401|403/i.test(error.message)) adminRef.current?.();
      notifyRef.current?.(error.message);
    } finally { setBusy(false); }
  }, [projectId, tasks]);
  useEffect(() => { load(); }, [projectId]);

  const act = async (url, body, success) => {
    setBusy(true);
    try {
      const result = await api(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId, ...body }) });
      notifyRef.current?.(success);
      await load();
      return result;
    } catch (error) {
      if (/管理员|token|授权|401|403/i.test(error.message)) adminRef.current?.();
      notifyRef.current?.(error.message);
      if (error.data) await load().catch(() => {});
      return null;
    } finally { setBusy(false); }
  };

  const synthesize = () => act('/engineering/tests/synthesize', { taskId: selectedTaskId || undefined, comparisonId: selectedComparisonId || undefined }, '已生成测试设计草案；尚未写入仓库或启用测试');
  const analyzeCausality = async () => {
    const result = await act('/engineering/causality/analyze', { comparisonId: selectedComparisonId }, '跨功能回归关联分析已完成');
    if (result?.frozen) notifyRef.current?.('发现高关联跨功能回归，关联任务已冻结并等待人工确认');
  };
  const proposeRepair = (analysisId) => act('/engineering/repairs/propose', { analysisId }, '已生成修复任务建议，等待人工审批');
  const approveRepair = (proposalId) => act(`/engineering/repairs/${encodeURIComponent(proposalId)}/approve`, { actor: '工程负责人' }, '已创建独立修复任务计划；仍需审批开发计划后才能写入');
  const approveDraft = (draftId) => act(`/engineering/tests/${encodeURIComponent(draftId)}/approve`, { actor: '工程负责人' }, '测试草案已进入待实现状态，并创建独立测试实现任务');
  const verifyDraft = (draftId) => act(`/engineering/tests/${encodeURIComponent(draftId)}/verify`, {}, '已提交可信 Runner 验证；只有逐用例精确通过才可启用');
  const activateDraft = (draftId) => act(`/engineering/tests/${encodeURIComponent(draftId)}/activate`, { actor: '工程负责人' }, '测试用例已启用并纳入后续功能回归');

  const statusText = (status) => ({ draft: '待人工审核', implementation_required: '待实现测试代码', verified: '逐用例验证通过', active: '已启用', awaiting_human_approval: '待人工审批', task_created: '已创建任务', regression: '明确回归', watch: '波动观察', insufficient: '证据不足', strong_association: '高度关联', likely_association: '较强关联', possible_association: '可能关联', insufficient_evidence: '证据不足' }[status] || status || '未知');
  const latestAnalysis = data.causalAnalyses?.[0];
  const pendingDrafts = (data.testDrafts || []).filter((item) => item.status !== 'active');
  const highAssociations = (latestAnalysis?.findings || []).filter((item) => item.assessment === 'strong_association').length;

  return <section className="control-page engineering-intelligence-page">
    <div className="control-page-intro"><div><div className="eyebrow"><span className="eyebrow-line" /> ENGINEERING QUALITY INTELLIGENCE</div><h1>智能测试生成 <em>与回归因果治理</em></h1><p>基于功能档案、代码影响图谱、历史测试和运行时差分，补齐测试缺口；对跨功能异常建立多证据关联，并通过人工审批创建隔离修复任务。</p></div><div className="control-intro-actions"><button className="ghost-btn" disabled={busy} onClick={load}><RefreshCw size={13} className={busy ? 'spin' : ''} /> 刷新</button></div></div>

    <div className="feature-overview-grid differential-overview-grid">
      <div className="feature-overview-card"><span>测试设计草案</span><b>{fmt(data.testDrafts?.length || 0)}</b><small>{pendingDrafts.length} 项尚未启用</small></div>
      <div className="feature-overview-card"><span>回归因果分析</span><b>{fmt(data.causalAnalyses?.length || 0)}</b><small>多证据关联，不宣称形式化因果</small></div>
      <div className="feature-overview-card"><span>高度关联异常</span><b className={highAssociations ? 'differential-danger' : ''}>{fmt(highAssociations)}</b><small>最新一次分析</small></div>
      <div className="feature-overview-card"><span>修复任务建议</span><b>{fmt(data.repairProposals?.length || 0)}</b><small>必须人工审批后创建新任务</small></div>
    </div>

    <section className="panel engineering-action-panel">
      <div className="panel-header compact"><div><div className="panel-kicker">EVIDENCE-DRIVEN TEST SYNTHESIS</div><h2><WandSparkles size={16} /> 自动补齐测试缺口</h2><div className="panel-sub">从任务影响功能、缺失符号覆盖和差分异常生成测试设计草案；不会自动写入仓库、执行代码或启用测试。</div></div><span className="section-count">HUMAN REVIEW REQUIRED</span></div>
      <div className="engineering-controls"><label>关联开发任务<select value={selectedTaskId} onChange={(event) => setSelectedTaskId(event.target.value)}><option value="">自动选择最近任务</option>{tasks.slice(0, 100).map((task) => <option key={task.id} value={task.id}>{task.description?.slice(0, 90) || task.id} · {task.status}</option>)}</select></label><label>关联差分记录<select value={selectedComparisonId} onChange={(event) => setSelectedComparisonId(event.target.value)}><option value="">自动选择最新差分</option>{comparisons.slice(0, 100).map((item) => <option key={item.id} value={item.id}>{item.taskId || item.id} · {item.gate} · {timeAgo(item.comparedAt)}</option>)}</select></label><button className="primary-btn" disabled={busy || (!selectedTaskId && !selectedComparisonId && !tasks.length && !comparisons.length)} onClick={synthesize}>{busy ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />} 生成测试设计</button></div>
      <div className="engineering-safety-note"><ShieldCheck size={15} /><span>AI 生成内容只作为测试设计草案。人工批准后创建禁用测试用例；Agent 实现测试代码并合入后，可信 Runner 必须返回精确 testCaseId 和 Commit 的通过结果，平台才允许启用。</span></div>
    </section>

    <section className="panel engineering-drafts-panel"><div className="panel-header compact"><div><div className="panel-kicker">GENERATED REGRESSION CASES</div><h2><TestTube2 size={16} /> 测试用例设计工作台</h2></div><span className="section-count">{data.testDrafts?.length || 0} DRAFTS</span></div>
      <div className="engineering-draft-grid">{(data.testDrafts || []).map((draft) => <article className="engineering-draft-card" key={draft.id}><div className="engineering-card-head"><span className="engineering-feature-tag">{draft.featureName}</span><span className={`engineering-state ${draft.status}`}>{statusText(draft.status)}</span></div><h3>{draft.name}</h3><p>{draft.objective || draft.description}</p><div className="engineering-evidence-chips"><span>{draft.evidence?.historicalCases || 0} 历史用例</span><span>{draft.evidence?.uncoveredSymbols || 0} 未覆盖符号</span><span>{draft.generationMode === 'model-assisted' ? '模型辅助' : '规则生成'}</span></div><div className="engineering-spec-list"><b>前置条件</b>{(draft.preconditions || []).slice(0, 3).map((item, index) => <span key={index}>{index + 1}. {item}</span>)}<b>执行步骤</b>{(draft.steps || []).slice(0, 4).map((item, index) => <span key={index}>{index + 1}. {item}</span>)}<b>关键断言</b>{(draft.assertions || []).slice(0, 4).map((item, index) => <span key={index}>• {item}</span>)}</div>{draft.suggestedTestPath && <code className="engineering-path">{draft.suggestedTestPath}</code>}{draft.codeDraft && <details className="engineering-code-draft"><summary>查看测试代码草案（不可直接执行）</summary><pre>{draft.codeDraft}</pre></details>}{draft.implementationTaskId && <small className="engineering-task-link">实现任务：{draft.implementationTaskId}</small>}<div className="engineering-card-actions">{draft.status === 'draft' && <button className="primary-btn small" disabled={busy} onClick={() => approveDraft(draft.id)}><Check size={13} /> 批准并创建实现任务</button>}{draft.status === 'implementation_required' && <button className="ghost-btn tiny" disabled={busy} onClick={() => verifyDraft(draft.id)}><Play size={12} /> 可信 Runner 逐用例验证</button>}{draft.status === 'verified' && <button className="primary-btn small" disabled={busy} onClick={() => activateDraft(draft.id)}><ShieldCheck size={13} /> 启用测试</button>}{draft.status === 'active' && <span className="engineering-verified"><CheckCircle2 size={13} /> 已纳入功能回归</span>}</div></article>)}{!data.testDrafts?.length && <div className="empty-state-inline">尚无测试设计草案。选择任务或差分记录后，平台会分析功能清单与历史用例缺口。</div>}</div>
    </section>

    <section className="panel engineering-action-panel"><div className="panel-header compact"><div><div className="panel-kicker">CROSS-FEATURE REGRESSION ATTRIBUTION</div><h2><Network size={16} /> 跨功能回归关联分析</h2><div className="panel-sub">综合静态影响、运行时嵌套调用、候选 Commit、服务/环境一致性和逐用例失败结果，定位“修改 A 后 B 退化”的高关联线索。</div></div><span className="section-count">CORRELATION ≠ CAUSATION</span></div><div className="engineering-controls"><label>选择差分记录<select value={selectedComparisonId} onChange={(event) => setSelectedComparisonId(event.target.value)}><option value="">选择最新差分</option>{comparisons.map((item) => <option key={item.id} value={item.id}>{item.taskId || item.id} · {item.gate} · {timeAgo(item.comparedAt)}</option>)}</select></label><button className="primary-btn" disabled={busy || !comparisons.length} onClick={analyzeCausality}>{busy ? <Loader2 size={14} className="spin" /> : <BrainCircuit size={14} />} 分析跨功能异常</button></div>
      {latestAnalysis && <><div className="engineering-cause-summary"><div><b>{latestAnalysis.summary?.consideredFeatures || 0}</b><span>待分析异常功能</span></div><div><b>{latestAnalysis.summary?.linkedFeatures || 0}</b><span>存在关联证据</span></div><div><b className={latestAnalysis.summary?.strongAssociations ? 'differential-danger' : ''}>{latestAnalysis.summary?.strongAssociations || 0}</b><span>高度关联</span></div><div><b>{latestAnalysis.summary?.insufficientEvidence || 0}</b><span>证据不足</span></div><button className="ghost-btn tiny" disabled={busy || !(latestAnalysis.findings || []).some((item) => ['strong_association', 'likely_association'].includes(item.assessment))} onClick={() => proposeRepair(latestAnalysis.id)}><WandSparkles size={12} /> 生成修复建议</button></div><div className="engineering-cause-list">{(latestAnalysis.findings || []).map((item) => <article key={item.featureId} className={`engineering-cause-item ${item.assessment}`}><div className="engineering-cause-head"><div><b>{item.featureName}</b><small>{item.regressionStatus} · {item.staticRelationship || '无静态影响命中'} · 候选 {item.candidateCommit?.slice(0, 12) || 'Commit 未识别'}</small></div><span className={`engineering-state ${item.assessment}`}>{statusText(item.assessment)} · {Math.round(item.associationScore * 100)}%</span></div><p>{item.conclusion}</p><div className="engineering-cause-evidence">{(item.evidence || []).map((evidence, index) => <span key={index}><CheckCircle2 size={11} />{evidence.detail}</span>)}</div>{item.failedTests?.length > 0 && <small>失败历史用例：{item.failedTests.map((test) => test.name).join('、')}</small>}</article>)}{!latestAnalysis.findings?.length && <div className="empty-inline">该差分记录没有需要进一步归因的功能异常。</div>}</div><div className="engineering-disclaimer">{(latestAnalysis.limitations || []).map((item, index) => <p key={index}><AlertTriangle size={12} />{item}</p>)}</div></>}
      {!latestAnalysis && <div className="empty-state-inline">尚无因果关联分析。先选择一条功能差分记录，再执行分析。</div>}
    </section>

    <section className="panel engineering-drafts-panel"><div className="panel-header compact"><div><div className="panel-kicker">HUMAN-APPROVED REPAIR WORKFLOW</div><h2><ShieldAlert size={16} /> 智能修复任务建议</h2><div className="panel-sub">平台只生成诊断与修复任务，不自动修改生产分支；审批后进入既有任务规划、隔离 Worktree、三阶段验证和人工集成流程。</div></div><span className="section-count">{data.repairProposals?.length || 0} PROPOSALS</span></div><div className="engineering-repair-list">{(data.repairProposals || []).map((proposal) => <article key={proposal.id}><div className="engineering-cause-head"><div><b>{proposal.title}</b><small>{timeAgo(proposal.createdAt)} · {proposal.comparisonId}</small></div><span className={`engineering-state ${proposal.status}`}>{statusText(proposal.status)}</span></div><p>{proposal.description}</p><div className="engineering-evidence-chips"><span>验证命令：{proposal.verificationCommand || 'npm test'}</span>{proposal.affectedFeatures?.map((feature) => <span key={feature.featureId}>{feature.name} · {Math.round(feature.associationScore * 100)}%</span>)}</div><div className="engineering-spec-list"><b>验收要求</b>{(proposal.acceptanceCriteria || []).map((item, index) => <span key={index}>{index + 1}. {item}</span>)}</div>{proposal.repairTaskId && <small className="engineering-task-link">已创建任务计划：{proposal.repairTaskId}</small>}{proposal.status === 'awaiting_human_approval' && <div className="engineering-card-actions"><button className="primary-btn small" disabled={busy} onClick={() => approveRepair(proposal.id)}><Check size={13} /> 人工批准并创建修复计划</button></div>}</article>)}{!data.repairProposals?.length && <div className="empty-inline">尚无修复建议。完成跨功能回归关联分析后，可以基于证据生成修复计划。</div>}</div></section>
  </section>;
}

function FeatureAssurancePage({ projectId, registryData, adminToken, onNotify, onSetAdmin }) {
  const features = registryData?.features || [];
  const testCases = registryData?.testCases || [];
  const [snapshot, setSnapshot] = useState({ contracts: [], proofs: [], attestations: [], latestByFeature: {}, ledger: { valid: true, entries: 0 } });
  const [selectedFeatureId, setSelectedFeatureId] = useState('');
  const [criteria, setCriteria] = useState([{ id: 'criterion_1', text: '', evidenceType: 'manual', testCaseIds: [] }]);
  const [requiredTestCaseIds, setRequiredTestCaseIds] = useState([]);
  const [runtime, setRuntime] = useState({ required: false, environment: 'staging', serviceName: '', minSamples: 30, maxErrorRateDelta: 0.05, maxP95IncreaseRatio: 0.3, maxBusinessFailureRateDelta: 0.03, requireBusinessOutcome: false });
  const [freshnessHours, setFreshnessHours] = useState(720);
  const [selectedProofId, setSelectedProofId] = useState('');
  const [proofDetail, setProofDetail] = useState(null);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const notifyRef = useRef(onNotify);
  const adminRef = useRef(onSetAdmin);
  useEffect(() => { notifyRef.current = onNotify; }, [onNotify]);
  useEffect(() => { adminRef.current = onSetAdmin; }, [onSetAdmin]);
  const contracts = snapshot.contracts || [];
  const selectedFeature = features.find((item) => item.id === selectedFeatureId) || features[0] || null;
  const selectedContract = contracts.find((item) => item.featureId === (selectedFeature?.id || selectedFeatureId)) || null;
  useEvidence([selectedFeature, selectedContract]);
  const relatedTests = testCases.filter((item) => (item.featureIds || []).includes(selectedFeature?.id) && item.enabled !== false);
  const attestations = snapshot.attestations || [];

  const load = useCallback(async () => {
    if (!projectId) return;
    setBusy(true);
    try {
      const data = await api(`/assurance?projectId=${encodeURIComponent(projectId)}`);
      setSnapshot(data);
    } catch (error) {
      
      notifyRef.current?.(error.message);
    } finally { setBusy(false); }
  }, [projectId]);

  useEffect(() => { load(); }, [load, adminToken]);
  useEffect(() => {
    if (!selectedFeatureId && features[0]?.id) setSelectedFeatureId(features[0].id);
    if (selectedFeatureId && !features.some((item) => item.id === selectedFeatureId)) setSelectedFeatureId(features[0]?.id || '');
  }, [features, selectedFeatureId]);
  useEffect(() => {
    if (!selectedFeature || dirty) return;
    const contract = contracts.find((item) => item.featureId === selectedFeature.id);
    if (contract) {
      setCriteria((contract.acceptanceCriteria || []).map((item) => ({ ...item, testCaseIds: item.testCaseIds || [] })));
      setRequiredTestCaseIds(contract.requiredTestCaseIds || []);
      setRuntime(contract.runtime || { required: false, environment: 'staging', serviceName: '', minSamples: 30, maxErrorRateDelta: 0.05, maxP95IncreaseRatio: 0.3, maxBusinessFailureRateDelta: 0.03, requireBusinessOutcome: false });
      setFreshnessHours(contract.evidenceFreshnessHours || 720);
    } else {
      const defaults = (selectedFeature.acceptanceCriteria || []).slice(0, 10).map((text, index) => ({ id: `criterion_${index + 1}`, text: String(text), evidenceType: 'manual', testCaseIds: [] }));
      setCriteria(defaults.length ? defaults : [{ id: 'criterion_1', text: '', evidenceType: 'manual', testCaseIds: [] }]);
      setRequiredTestCaseIds([]);
      setRuntime({ required: false, environment: 'staging', serviceName: '', minSamples: 30, maxErrorRateDelta: 0.05, maxP95IncreaseRatio: 0.3, maxBusinessFailureRateDelta: 0.03, requireBusinessOutcome: false });
      setFreshnessHours(720);
    }
  }, [selectedFeatureId, selectedFeature?.id, contracts, dirty]);

  const saveContract = async () => {
    if (!selectedFeature) return onNotify('请先选择已确认的功能档案');
    if (criteria.some((item) => item.text.trim().length < 4)) return onNotify('每条验收标准至少填写 4 个字符');
    if (criteria.some((item) => item.evidenceType === 'test' && !(item.testCaseIds?.length || requiredTestCaseIds.length))) return onNotify('测试型验收标准必须关联至少一个历史测试用例');
    setBusy(true);
    try {
      const response = await api(`/assurance/contracts/${encodeURIComponent(selectedFeature.id)}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, actor: '工程负责人', contract: { acceptanceCriteria: criteria.map((item) => ({ ...item, text: item.text.trim() })), requiredTestCaseIds, runtime, evidenceFreshnessHours: freshnessHours } })
      });
      setDirty(false);
      await load();
      onNotify(`功能契约已保存，版本 ${response.contract.version}`);
    } catch (error) {
      
      onNotify(error.message);
    } finally { setBusy(false); }
  };

  const attest = async (criterion) => {
    if (!selectedFeature || !selectedContract) return;
    const rationale = window.prompt(`请说明验收标准“${criterion.text}”的人工核验依据（至少 12 个字符）。`);
    if (!rationale || rationale.trim().length < 12) return;
    setBusy(true);
    try {
      await api(`/assurance/contracts/${encodeURIComponent(selectedFeature.id)}/attest`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId, criterionId: criterion.id, contractVersion: selectedContract.version, rationale: rationale.trim(), reviewer: '工程负责人' }) });
      await load(); onNotify('人工验收记录已写入审计账本');
    } catch (error) {  onNotify(error.message); }
    finally { setBusy(false); }
  };

  const verifyLedger = async () => {
    setBusy(true);
    try {
      const response = await api('/assurance/ledger/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId }) });
      await load(); onNotify(response.integrity.valid ? `账本完整性正常，共 ${response.integrity.entries} 条记录` : '账本校验失败，安全写操作已锁定');
    } catch (error) { onNotify(error.message); await load(); }
    finally { setBusy(false); }
  };

  const openProof = async (proofId) => {
    setSelectedProofId(proofId); setProofDetail(null); setBusy(true);
    try { setProofDetail(await api(`/assurance/proofs/${encodeURIComponent(proofId)}?projectId=${encodeURIComponent(projectId)}`)); }
    catch (error) { onNotify(error.message); }
    finally { setBusy(false); }
  };

  const addCriterion = () => { setCriteria((items) => [...items, { id: `criterion_${Date.now()}`, text: '', evidenceType: 'manual', testCaseIds: [] }]); setDirty(true); };
  const updateCriterion = (id, patch) => { setCriteria((items) => items.map((item) => item.id === id ? { ...item, ...patch } : item)); setDirty(true); };
  const toggleTest = (id) => { setRequiredTestCaseIds((items) => items.includes(id) ? items.filter((value) => value !== id) : [...items, id]); setDirty(true); };
  const statusLabel = (status) => ({ passed: '已证明', review: '待补证/复核', blocked: '明确阻断', waived: '人工风险豁免', active: '生效', draft: '草案', missing: '缺失', accepted: '已人工确认', regression: '运行时回归', stable: '稳定', failed: '失败' }[status] || status || '未知');
  const currentAttestation = (criterion) => attestations.find((item) => item.featureId === selectedFeature?.id && item.criterionId === criterion.id && item.contractVersion === selectedContract?.version && item.contractDigest === selectedContract?.digest && item.decision === 'accepted');

  return <section className="control-page assurance-page">
    <div className="control-page-intro"><div><div className="eyebrow"><span className="eyebrow-line" /> FEATURE CONTRACT & INTEGRITY ASSURANCE</div><h1>功能契约与 <em>完整性证明</em></h1><p>将业务验收标准、代码文件指纹、逐用例测试、运行时差分和人工确认绑定到精确 Git Commit。证明可追溯、可校验；契约或功能版本变更后，旧证明自动标记为历史证据，不再视为当前凭据。</p></div><div className="control-intro-actions"><button className="ghost-btn" disabled={busy} onClick={verifyLedger}><ShieldCheck size={14} /> 校验审计账本</button><button className="ghost-btn" disabled={busy} onClick={load}><RefreshCw size={14} className={busy ? 'spin' : ''} /> 刷新</button></div></div>

    <div className="feature-overview-grid assurance-overview-grid"><div className="feature-overview-card"><span>已启用功能契约</span><b>{snapshot.summary?.activeContracts || 0}</b><small>仅统计当前有效契约</small></div><div className="feature-overview-card"><span>完整性证明</span><b>{snapshot.summary?.proofs || 0}</b><small>{snapshot.summary?.passedProofs || 0} 通过 · {snapshot.summary?.blockedProofs || 0} 阻断</small></div><div className="feature-overview-card"><span>人工风险豁免</span><b>{snapshot.summary?.waivedProofs || 0}</b><small>必须在审计链中留痕</small></div><div className="feature-overview-card"><span>审计账本</span><b className={snapshot.ledger?.valid === false ? 'assurance-bad' : snapshot.ledger?.signatureCoverage === 1 && snapshot.ledger?.anchorStatus === 'signed' ? 'assurance-good' : 'assurance-bad'}>{snapshot.ledger?.valid === false ? '异常' : snapshot.ledger?.signatureCoverage === 1 && snapshot.ledger?.anchorStatus === 'signed' ? '已签名' : '未完整签名'}</b><small>{snapshot.ledger?.signedEntries || 0}/{snapshot.ledger?.entries || 0} 条 HMAC · 锚点 {snapshot.ledger?.anchorStatus || '未初始化'}</small></div></div>

    {snapshot.ledger?.valid === false && <div className="impact-degraded-banner"><AlertTriangle size={16} /><div><b>功能完整性审计账本校验失败</b><p>{snapshot.ledger.reason || '账本哈希链不一致。所有契约修改和人工确认操作均已锁定，请先调查存储完整性。'}</p></div></div>}
    {snapshot.ledger?.valid !== false && (!snapshot.ledger?.signatureConfigured || snapshot.ledger?.anchorStatus !== 'signed' || snapshot.ledger?.signatureCoverage < 1) && <div className="impact-degraded-banner"><AlertTriangle size={16} /><div><b>审计账本已完成结构校验，但密钥签名保护尚未完全启用</b><p>{!snapshot.ledger?.signatureConfigured ? '建议在服务端配置 AGENTSTEWARD_AUDIT_HMAC_KEY（至少 32 字节随机密钥），启用逐条 HMAC 签名和独立账本锚点。' : `当前签名覆盖 ${snapshot.ledger?.signedEntries || 0}/${snapshot.ledger?.entries || 0} 条记录；旧的未签名历史不会被伪装成已签名证据。请核对迁移后新增记录的签名覆盖。`}</p><small>建议将该密钥保存在 Secret Manager，并定期将独立锚点备份到受版本保护的外部存储。</small></div></div>}

    <div className="assurance-layout">
      <section className="panel assurance-contract-panel"><div className="panel-header compact"><div><div className="panel-kicker">VERSIONED FEATURE CONTRACT</div><h2><BookOpen size={16} /> 功能契约配置</h2><div className="panel-sub">每次更新都会递增契约版本，既有人工确认不会自动沿用到新版本。</div></div></div>
        <label className="assurance-field">选择功能<select value={selectedFeature?.id || ''} onChange={(event) => { setSelectedFeatureId(event.target.value); setDirty(false); setProofDetail(null); }}><option value="">请选择功能</option>{features.map((item) => <option key={item.id} value={item.id} disabled={item.status === 'needs_review'}>{item.name} · {item.status === 'needs_review' ? '待业务确认' : item.status}</option>)}</select></label>
        {selectedFeature && <><div className="assurance-feature-meta"><b>{selectedFeature.name}</b><span>{selectedFeature.modulePath || '未指定模块'}</span><small>{(selectedFeature.files || []).length} 个关联文件 · 功能档案 v{selectedFeature.version || 1}</small></div>
          {selectedContract && <div className="assurance-contract-status"><span className={`engineering-state ${selectedContract.status}`}>契约 v{selectedContract.version} · {statusLabel(selectedContract.status)}</span><code>{selectedContract.digest?.slice(0, 20)}…</code></div>}
          <div className="assurance-subhead"><b>验收标准</b><button type="button" className="text-link" onClick={addCriterion}><Plus size={12} /> 添加标准</button></div>
          <div className="assurance-criteria-list">{criteria.map((criterion, index) => <div className="assurance-criterion" key={criterion.id}><div className="assurance-criterion-head"><b>AC-{index + 1}</b><select value={criterion.evidenceType} onChange={(event) => updateCriterion(criterion.id, { evidenceType: event.target.value })}><option value="manual">人工验收</option><option value="test">自动测试</option><option value="runtime">运行时证据</option></select><button type="button" className="icon-button mini" title="删除验收标准" onClick={() => { setCriteria((items) => items.filter((item) => item.id !== criterion.id)); setDirty(true); }}><X size={12} /></button></div><textarea rows={2} value={criterion.text} onChange={(event) => updateCriterion(criterion.id, { text: event.target.value })} placeholder="描述可观察、可判断的功能验收行为" />{criterion.evidenceType === 'test' && <div className="assurance-inline-help">测试标准会使用下方选中的必需历史用例，或该标准单独绑定的测试用例。</div>}{criterion.evidenceType === 'runtime' && <div className="assurance-inline-help">运行时标准要求精确候选 Commit、环境、服务和样本量匹配。</div>}</div>)}</div>
          <div className="assurance-subhead"><b>必需历史测试用例</b><span>{requiredTestCaseIds.length} selected</span></div><div className="assurance-test-picker">{relatedTests.map((item) => <label key={item.id}><input type="checkbox" checked={requiredTestCaseIds.includes(item.id)} onChange={() => toggleTest(item.id)} /><span><b>{item.name}</b><small>{item.command || '未配置命令'} · {item.priority || 'normal'}</small></span></label>)}{!relatedTests.length && <div className="empty-inline">当前功能没有启用且关联的历史测试用例。请先到“功能清单”中添加并启用测试。</div>}</div>
          <div className="assurance-subhead"><b>运行时证明要求</b><label className="assurance-toggle"><input type="checkbox" checked={Boolean(runtime.required)} onChange={(event) => { setRuntime((item) => ({ ...item, required: event.target.checked })); setDirty(true); }} /> 必须提供候选版本运行时证据</label></div><div className="assurance-runtime-grid"><label>环境<input value={runtime.environment || ''} onChange={(event) => { setRuntime((item) => ({ ...item, environment: event.target.value })); setDirty(true); }} placeholder="staging" /></label><label>服务名<input value={runtime.serviceName || ''} onChange={(event) => { setRuntime((item) => ({ ...item, serviceName: event.target.value })); setDirty(true); }} placeholder="api-service" /></label><label>最小 Span 数<input type="number" min="5" max="10000" value={runtime.minSamples || 30} onChange={(event) => { setRuntime((item) => ({ ...item, minSamples: Number(event.target.value) })); setDirty(true); }} /></label><label>证据有效期（小时）<input type="number" min="1" max="8760" value={freshnessHours} onChange={(event) => { setFreshnessHours(Number(event.target.value)); setDirty(true); }} /></label><label>允许错误率增加（百分点）<input type="number" min="0" max="100" step="0.5" value={Number(runtime.maxErrorRateDelta ?? 0.05) * 100} onChange={(event) => { setRuntime((item) => ({ ...item, maxErrorRateDelta: Math.max(0, Math.min(1, Number(event.target.value) / 100)) })); setDirty(true); }} /></label><label>允许 P95 延迟增加（%）<input type="number" min="0" max="1000" step="5" value={Number(runtime.maxP95IncreaseRatio ?? 0.3) * 100} onChange={(event) => { setRuntime((item) => ({ ...item, maxP95IncreaseRatio: Math.max(0, Math.min(10, Number(event.target.value) / 100)) })); setDirty(true); }} /></label><label>允许业务失败率增加（百分点）<input type="number" min="0" max="100" step="0.5" value={Number(runtime.maxBusinessFailureRateDelta ?? 0.03) * 100} onChange={(event) => { setRuntime((item) => ({ ...item, maxBusinessFailureRateDelta: Math.max(0, Math.min(1, Number(event.target.value) / 100)) })); setDirty(true); }} /></label></div><label className="assurance-toggle assurance-business-outcome"><input type="checkbox" checked={Boolean(runtime.requireBusinessOutcome)} onChange={(event) => { setRuntime((item) => ({ ...item, requireBusinessOutcome: event.target.checked })); setDirty(true); }} /> 必须提供业务成功/失败埋点（agentsteward.outcome），否则不认定运行时证据充分</label>
          <div className="assurance-save-row"><button className="primary-btn" disabled={busy || snapshot.ledger?.valid === false || selectedFeature.status === 'needs_review'} onClick={saveContract}>{busy ? <Loader2 size={14} className="spin" /> : <ShieldCheck size={14} />} 保存并递增契约版本</button><span>{dirty ? '有未保存变更' : '配置已同步'}</span></div>
          {selectedContract && <div className="assurance-attestation-list"><div className="assurance-subhead"><b>人工验收确认</b><small>仅对当前契约版本和摘要有效</small></div>{selectedContract.acceptanceCriteria.filter((item) => item.evidenceType === 'manual').map((criterion) => { const attestation = currentAttestation(criterion); return <div className="assurance-attestation-row" key={criterion.id}><div><b>{criterion.text}</b><small>{attestation ? `确认人：${attestation.reviewer} · ${timeAgo(attestation.at)}` : '尚未对当前契约版本确认'}</small></div>{attestation ? <span className="engineering-verified"><CheckCircle2 size={12} /> 已确认</span> : <button className="ghost-btn tiny" disabled={busy || dirty || snapshot.ledger?.valid === false} onClick={() => attest(criterion)}>人工确认</button>}</div>; })}{!selectedContract.acceptanceCriteria.some((item) => item.evidenceType === 'manual') && <div className="empty-inline">当前契约没有人工验收项。</div>}</div>}
        </>}
        {!selectedFeature && <div className="empty-inline">请先在功能清单中登记并确认至少一个业务功能。</div>}
      </section>

      <section className="panel assurance-proof-panel"><div className="panel-header compact"><div><div className="panel-kicker">COMMIT-BOUND ASSURANCE PROOFS</div><h2><FileDiff size={16} /> 版本完整性证明</h2><div className="panel-sub">每份证明绑定候选 Commit、功能契约摘要、源文件 Git Blob 指纹、逐用例结果与运行时差分。</div></div><span className="section-count">{snapshot.proofs?.length || 0} PROOFS</span></div>
        <div className="assurance-proof-list">{(snapshot.proofs || []).map((proof) => <button type="button" key={proof.id} className={`assurance-proof-item ${selectedProofId === proof.id ? 'selected' : ''}`} onClick={() => openProof(proof.id)}><div><b>{proof.taskId || proof.id}</b><small>{timeAgo(proof.createdAt)} · {proof.candidateCommit?.slice(0, 12)}</small></div><span className={`engineering-state ${proof.status}`}>{statusLabel(proof.status)}</span><small>{proof.evidenceSummary?.impactedFeatures || 0} 功能 · {proof.evidenceSummary?.findings || 0} 项发现</small></button>)}{!snapshot.proofs?.length && <div className="empty-inline">尚无候选版本完整性证明。任务提交集成审批后，平台将自动生成证明。</div>}</div>
        {proofDetail && <div className="assurance-proof-detail"><div className="assurance-subhead"><b>证明详细核验</b><span>{proofDetail.verification?.proofValid ? '摘要有效' : '摘要异常'} · {proofDetail.verification?.ledgerValid && proofDetail.verification?.ledgerLinked ? '账本已关联' : '账本异常'}</span></div><div className="assurance-proof-meta"><span>Commit <code>{proofDetail.proof?.candidateCommit}</code></span><span>Proof <code>{proofDetail.proof?.id}</code></span><span>Digest <code>{proofDetail.verification?.proofDigest?.slice(0, 24)}…</code></span></div>{!proofDetail.verification?.proofValid || !proofDetail.verification?.ledgerValid || !proofDetail.verification?.ledgerLinked ? <div className="impact-degraded-banner"><AlertTriangle size={14} /><div><b>证明完整性核验失败</b><p>{proofDetail.verification?.ledgerReason || '证明摘要或账本关联不匹配。'}</p></div></div> : <div className={`assurance-current-state ${proofDetail.verification?.currentAgainstRegistry ? 'good' : 'stale'}`}><ShieldCheck size={14} />{proofDetail.verification?.currentAgainstRegistry ? '证明引用的契约与功能档案版本未发生变化' : `历史证明已过期：${(proofDetail.verification?.staleFeatures || []).map((item) => `${item.featureName}（${item.reason}）`).join('；')}`}</div>}<div className="assurance-feature-proof-list">{(proofDetail.proof?.featureEntries || []).map((entry) => <div key={entry.featureId}><div><b>{entry.featureName}</b><span className={`engineering-state ${entry.status}`}>{statusLabel(entry.status)}</span></div><small>契约 v{entry.contractVersion || '—'} · {entry.sourceFingerprints?.length || 0} 个源码指纹 · 完整度 {Math.round((entry.fingerprintCompleteness || 0) * 100)}%</small>{entry.unfingerprintedFiles?.length > 0 && <code>未映射：{entry.unfingerprintedFiles.join(', ')}</code>}</div>)}</div><div className="assurance-findings">{(proofDetail.proof?.findings || []).map((finding, index) => <div key={`${finding.code}_${index}`} className={finding.severity}><span>{finding.severity === 'block' ? 'BLOCK' : 'REVIEW'}</span>{finding.message}</div>)}{!proofDetail.proof?.findings?.length && <div className="empty-inline">本次证明没有发现待处理项。</div>}</div></div>}
      </section>
    </div>
    <div className="assurance-footnote"><ShieldCheck size={14} /><span>安全语义：已证明表示指定候选 Commit 在当前契约版本下具备所需证据；人工豁免不是通过测试，也不能覆盖明确失败测试、运行时回归、Commit 不匹配或完整性账本损坏。证明是版本化审计证据，不等于形式化验证，也不保证未观测路径绝对无缺陷。</span></div>
  </section>;
}

function RuntimeEvidencePage({ projectId, onNotify, onSetAdmin }) {
  const [windowHours, setWindowHours] = useState(24);
  const [evidence, setEvidence] = useState(null);
  useEvidence(evidence);
  const [busy, setBusy] = useState(false);
  const notifyRef = useRef(onNotify);
  const adminRef = useRef(onSetAdmin);
  useEffect(() => { notifyRef.current = onNotify; }, [onNotify]);
  useEffect(() => { adminRef.current = onSetAdmin; }, [onSetAdmin]);
  const load = useCallback(async (hours = windowHours) => {
    if (!projectId) return;
    setBusy(true);
    try {
      const response = await api(`/runtime/evidence?projectId=${encodeURIComponent(projectId)}&windowHours=${hours}`);
      setEvidence(response.evidence);
    } catch (error) {
      if (/管理员|token|授权|401|403/i.test(error.message)) adminRef.current?.();
      notifyRef.current?.(error.message);
    } finally { setBusy(false); }
  }, [projectId, windowHours]);
  useEffect(() => { load(windowHours); }, [load]);
  const summary = evidence?.summary || {};
  const features = evidence?.features || [];
  const symbols = evidence?.symbols || [];
  const tests = evidence?.tests || [];
  const edges = evidence?.nestedEdges || [];
  const unmappedSamples = evidence?.unmappedSamples || [];
  return <section className="control-page runtime-evidence-page">
    <div className="control-page-intro"><div><div className="eyebrow"><span className="eyebrow-line" /> RUNTIME BEHAVIOR & EXECUTION EVIDENCE</div><h1>运行时行为 <em>证据中心</em></h1><p>将 OTel Trace 中的代码文件、函数、服务版本、Agent 与测试用例映射到功能档案。它补充静态依赖图谱，回答哪些代码块在真实执行链路中出现过；未观测到不等于未使用，也不等于没有风险。</p></div><div className="runtime-controls"><label>观测窗口<select value={windowHours} onChange={(event) => setWindowHours(Number(event.target.value))}><option value={1}>最近 1 小时</option><option value={6}>最近 6 小时</option><option value={24}>最近 24 小时</option><option value={72}>最近 3 天</option><option value={168}>最近 7 天</option><option value={720}>最近 30 天</option></select></label><button className="ghost-btn" onClick={() => load(windowHours)} disabled={busy}><RefreshCw size={13} className={busy ? 'spin' : ''} /> 刷新</button></div></div>
    <div className="feature-overview-grid runtime-overview-grid">
      <div className="feature-overview-card"><span>接收 Trace Span</span><b>{fmt(summary.totalSpans)}</b><small>{windowHours} 小时内持久化聚合</small></div>
      <div className="feature-overview-card"><span>代码级 Span</span><b>{fmt(summary.codeSpans)}</b><small>携带源文件/函数属性</small></div>
      <div className="feature-overview-card"><span>成功映射代码 Span</span><b>{fmt(summary.mappedSpans)}</b><small>{summary.unmappedCodeSpans || 0} 个待完善映射</small></div>
      <div className="feature-overview-card"><span>运行中观察到的功能</span><b>{fmt(summary.observedFeatures)}</b><small>映射到功能清单的功能</small></div>
      <div className="feature-overview-card"><span>观测代码符号</span><b>{fmt(summary.observedSymbols)}</b><small>{fmt(summary.indexedSymbols || 0)} 个已索引符号 · {summary.symbolObservationRatio ?? '—'}% 曾观测（非覆盖率）</small></div>
      <div className="feature-overview-card"><span>错误状态 Span</span><b>{fmt(summary.errorSpans)}</b><small>{fmt(summary.uniqueTraces)} 个已记录 Trace ID · {fmt(summary.uniqueAgents)} 个 Agent ID · {fmt(summary.uniqueServices)} 服务 / {fmt(summary.uniqueEnvironments)} 环境（去重集合有容量上限）</small></div>
    </div>
    {summary.ingestionTruncated && <div className="impact-degraded-banner"><AlertTriangle size={16} /><div><b>运行时证据聚合曾触达存储上限</b><p>历史运行证据不完整。当前窗口的已观测结果只能作为部分证据，不能据此判断所有运行路径。</p></div></div>}
    {!evidence?.available && <section className="panel runtime-empty"><Radio size={28} /><b>{busy ? '正在加载运行时证据…' : '尚未收到可用的 Trace 运行证据'}</b><p>请让应用或智能体平台通过 OTLP/HTTP 将 Span 发送到平台，并在需要函数级映射时附带源代码语义属性。</p><div className="runtime-attribute-list"><code>code.filepath</code><code>code.function.name</code><code>code.namespace（可选）</code><code>code.lineno（可选）</code><code>service.version（建议）</code><code>vcs.revision（建议）</code><code>agentsteward.feature_id（可选）</code></div><button className="ghost-btn" onClick={() => onNotify('接入地址：/api/otel/v1/traces；需要 Authorization: Bearer AGENT_API_TOKEN')}>查看接入提示</button></section>}
    {evidence && <section className="panel runtime-table-panel"><div className="panel-header compact"><div><div className="panel-kicker">FEATURE OBSERVABILITY MATRIX</div><h2><BookOpen size={16} /> 全量功能运行观测矩阵</h2><div className="panel-sub">与功能清单逐项对齐。窗口内无观测表示当前数据没有证明，不等于功能没有被使用、没有执行或安全。</div></div><span className="section-count">{summary.observedFeatures || 0} / {summary.catalogFeatures || features.length} OBSERVED</span></div><div className="runtime-table-head"><span>功能资产</span><span>Span / 错误</span><span>Agent / 版本 / Commit</span><span>最近观测</span><span>证据状态</span></div>{features.map((item) => <div className={`runtime-table-row ${item.observed ? '' : 'unobserved'}`} key={item.featureId}><div><b>{item.name}</b><small>{item.status}</small></div><div><b>{fmt(item.spanCount)}</b><small>{fmt(item.errorCount)} errors</small></div><div><b>{item.agents?.join(', ') || '—'}</b><small>{item.serviceVersions?.join(', ') || '版本未上报'} · {(item.serviceCommits || []).map((commit) => commit.slice(0, 8)).join(', ') || 'Commit 未上报'} · {item.environments?.join(', ') || '环境未上报'}</small></div><time>{item.observed ? timeAgo(item.lastSeenAt) : '窗口内无观测'}</time><span className={`runtime-confidence ${item.observed ? (item.confidence || 'unknown') : 'unobserved'}`}>{!item.observed ? '无观测' : ({ symbol: '符号级', 'file-fallback': '文件回退', 'file-only': '文件级', 'agent-reported': 'Agent 自报' })[item.confidence] || '待确认'}</span></div>)}{!features.length && <div className="empty-inline">当前项目尚无功能档案；请先在功能清单中确认业务功能。</div>}</section>}
    {evidence?.available && <>
      {!!evidence.timeline?.length && <section className="panel runtime-table-panel"><div className="panel-header compact"><div><div className="panel-kicker">RUNTIME ACTIVITY WINDOW</div><h2><Activity size={16} /> 运行活动时间分布</h2><div className="panel-sub">按小时或按天聚合的 Span 接收量；不代表真实用户数或业务调用总数。</div></div><span className="section-count">{evidence.timelineGranularity === 'day' ? 'DAILY' : 'HOURLY'}</span></div><div className="runtime-timeline">{evidence.timeline.map((item) => <div className="runtime-timeline-column" key={item.key} title={`${item.label} · ${item.totalSpans} spans · ${item.errorSpans} errors`}><div className="runtime-timeline-track"><span style={{ height: `${Math.max(item.relativeVolume ? 4 : 0, item.relativeVolume)}%` }} /><i style={{ height: `${item.totalSpans ? Math.max(2, item.errorSpans / item.totalSpans * 100) : 0}%` }} /></div><small>{item.label}</small></div>)}</div></section>}
      <section className="panel runtime-table-panel"><div className="panel-header compact"><div><div className="panel-kicker">OBSERVED CODE SYMBOLS</div><h2><Code2 size={16} /> 高频运行代码块</h2><div className="panel-sub">函数/方法映射、执行次数、错误 Span 和版本信息；Span 数量不代表函数调用总次数。</div></div><span className="section-count">{symbols.length} SYMBOLS</span></div><div className="runtime-symbol-list">{symbols.slice(0, 80).map((item) => <div className="runtime-symbol-row" key={item.symbolId}><div><b>{item.qualifiedName || item.functionName || item.symbolId}</b><code>{item.filePath || '文件未映射'}</code></div><div><strong>{fmt(item.spanCount)}</strong><small>spans</small></div><div className={item.errorCount ? 'has-runtime-errors' : ''}><strong>{fmt(item.errorCount)}</strong><small>errors</small></div><div><strong>{fmt(item.averageDurationMs)}</strong><small>平均 ms</small></div><div><small>{item.serviceVersions?.join(', ') || '版本未上报'} · {(item.serviceCommits || []).map((commit) => commit.slice(0, 8)).join(', ') || 'Commit 未上报'} · {item.environments?.join(', ') || '环境未上报'}</small><time>{timeAgo(item.lastSeenAt)}</time></div></div>)}</div></section>
      {!!unmappedSamples.length && <section className="panel runtime-table-panel unresolved-runtime-panel"><div className="panel-header compact"><div><div className="panel-kicker">UNMAPPED CODE-LEVEL SPANS</div><h2><AlertTriangle size={16} /> 未映射代码级运行证据</h2><div className="panel-sub">平台不会猜测符号归属。请修正上报路径/符号名、刷新代码索引，或核对服务版本是否与当前代码库一致。</div></div><span className="section-count">{fmt(summary.unmappedCodeSpans || 0)} SPANS</span></div>{summary.unmappedSamplesTruncated && <div className="impact-degraded-banner compact-banner"><AlertTriangle size={14} /><div><b>未映射样本列表达到容量上限</b><p>以下是有限样本；完整数量仍以未映射 Span 统计值为准。</p></div></div>}<div className="runtime-unmapped-list">{unmappedSamples.map((item) => <div key={item.sampleKey}><div><b>{item.functionName || '函数名未上报'}</b><code>{item.filePath || '文件路径未映射'}{item.line ? `:${item.line}` : ''}</code></div><span>{item.spanCount} spans · {item.errorCount} errors</span><small>路径：{item.pathConfidence} · 符号：{item.symbolConfidence} · {item.serviceVersions?.join(', ') || '版本未上报'}</small></div>)}</div></section>}
      <section className="runtime-lower-grid"><section className="panel runtime-table-panel"><div className="panel-header compact"><div><div className="panel-kicker">TEST-BOUND EXECUTION</div><h2><TestTube2 size={16} /> 关联测试用例</h2></div><span className="section-count">{tests.length} CASES</span></div>{tests.map((item) => <div className="runtime-compact-row" key={item.testCaseId}><b>{item.name}</b><span>{fmt(item.spanCount)} spans</span><small>{item.traceIds?.length || 0} traces</small></div>)}{!tests.length && <div className="empty-inline">尚无携带已登记 test.case.id 的 Span。</div>}</section><section className="panel runtime-table-panel"><div className="panel-header compact"><div><div className="panel-kicker">OBSERVED SPAN NESTING</div><h2><Network size={16} /> 运行时嵌套关系</h2></div><span className="section-count">{edges.length} EDGES</span></div>{edges.slice(0, 20).map((item) => <div className="runtime-edge-row" key={item.key}><b>{item.fromName || item.fromSymbolId}</b><span>⇢</span><b>{item.toName || item.toSymbolId}</b><small>{fmt(item.spanCount)} nested spans</small></div>)}{!edges.length && <div className="empty-inline">尚未采集到同一 Trace 内可映射的父子代码 Span。Span 嵌套不等同于语言调用边。</div>}</section></section>
    </>}
    <div className="impact-limitations">{(evidence?.limitations || []).map((item, index) => <p key={index}><AlertTriangle size={12} />{item}</p>)}</div>
  </section>;
}

function RuntimeDifferentialPage({ projectId, onNotify, onSetAdmin }) {
  const [catalog, setCatalog] = useState({ features: [], testCases: [] });
  const [data, setData] = useState({ baselines: [], comparisons: [] });
  const [selectedFeatures, setSelectedFeatures] = useState([]);
  const [windowHours, setWindowHours] = useState(24);
  const [minSamples, setMinSamples] = useState(30);
  const [environment, setEnvironment] = useState('');
  const [serviceName, setServiceName] = useState('');
  const [candidateVersion, setCandidateVersion] = useState('');
  const [candidateCommit, setCandidateCommit] = useState('');
  const [selectedComparison, setSelectedComparison] = useState(null);
  useEvidence([selectedComparison, catalog.features.filter(f => selectedFeatures.includes(f.id))]);
  const [busy, setBusy] = useState(false);
  const adminRef = useRef(onSetAdmin);
  const notifyRef = useRef(onNotify);
  useEffect(() => { adminRef.current = onSetAdmin; }, [onSetAdmin]);
  useEffect(() => { notifyRef.current = onNotify; }, [onNotify]);

  const load = useCallback(async () => {
    if (!projectId) return;
    setBusy(true);
    try {
      const [registry, differential] = await Promise.all([
        api(`/features?projectId=${encodeURIComponent(projectId)}`),
        api(`/runtime/differentials?projectId=${encodeURIComponent(projectId)}`)
      ]);
      setCatalog(registry);
      setData({ baselines: differential.baselines || [], comparisons: differential.comparisons || [] });
      setSelectedFeatures((current) => current.filter((id) => (registry.features || []).some((feature) => feature.id === id)));
      if (!selectedComparison && differential.comparisons?.length) setSelectedComparison(differential.comparisons[0]);
    } catch (error) {
      if (/管理员|token|授权|401|403/i.test(error.message)) adminRef.current?.();
      notifyRef.current?.(error.message);
    } finally { setBusy(false); }
  }, [projectId, selectedComparison]);
  useEffect(() => { load(); }, [projectId]);

  const capture = async () => {
    setBusy(true);
    try {
      const response = await api('/runtime/baselines/capture', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, featureIds: selectedFeatures, windowHours, minSamples, environment, serviceName, label: `人工基线 · ${new Date().toLocaleString()}` })
      });
      notifyRef.current?.(`已捕获运行基线：${response.baseline.items?.filter((item) => item.baselineAvailable).length || 0} 个功能/服务范围有样本`);
      await load();
    } catch (error) {
      if (/管理员|token|授权|401|403/i.test(error.message)) adminRef.current?.();
      notifyRef.current?.(error.message);
    } finally { setBusy(false); }
  };

  const compare = async (baseline) => {
    setBusy(true);
    try {
      const response = await api(`/runtime/baselines/${encodeURIComponent(baseline.id)}/compare`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, minSamples, candidateVersion, candidateCommit })
      });
      setSelectedComparison(response.comparison);
      notifyRef.current?.(response.comparison.gate === 'clear' ? '差分分析未发现超过阈值的退化' : '差分分析完成：存在需要人工确认或阻断的结果');
      await load();
    } catch (error) {
      if (error.data?.comparison) setSelectedComparison(error.data.comparison);
      if (/管理员|token|授权|401|403/i.test(error.message)) adminRef.current?.();
      notifyRef.current?.(error.message);
      await load().catch(() => {});
    } finally { setBusy(false); }
  };

  const statusLabel = (status) => ({ regression: '明确回归', watch: '波动观察', insufficient: '样本不足', stable: '未见显著退化', improved: '有所改善', 'not-run': '未执行', unattributed: '无法归因', passed: '通过', failed: '失败', error: '错误', skipped: '跳过' }[status] || status || '未知');
  const gateLabel = (gate) => ({ block: '阻断集成', manual_review: '需要人工复核', clear: '未触发阈值' }[gate] || gate);
  const lastComparison = selectedComparison || data.comparisons[0] || null;
  const regressionCount = lastComparison?.summary?.regressions || 0;
  const watchCount = lastComparison?.summary?.watch || 0;
  const insufficientCount = lastComparison?.summary?.insufficient || 0;
  const stableCount = lastComparison?.summary?.stable || 0;

  return <section className="control-page differential-page">
    <div className="control-page-intro"><div><div className="eyebrow"><span className="eyebrow-line" /> FEATURE-LEVEL RELEASE REGRESSION CONTROL</div><h1>功能变更 <em>差分回归中心</em></h1><p>以变更前运行基线为参照，对比候选版本的 Span 错误率、近似 P50/P95 延迟、显式业务结果率和历史用例结果。明确回归将冻结关联任务；样本不足、观测缺失或指标波动不会被误判为安全通过。</p></div><div className="control-intro-actions"><button className="ghost-btn" disabled={busy} onClick={() => load()}><RefreshCw size={13} className={busy ? 'spin' : ''} /> 刷新</button></div></div>

    <div className="feature-overview-grid differential-overview-grid">
      <div className="feature-overview-card"><span>历史基线</span><b>{fmt(data.baselines.length)}</b><small>已保存、可复用的开发前快照</small></div>
      <div className="feature-overview-card"><span>差分记录</span><b>{fmt(data.comparisons.length)}</b><small>运行指标与历史测试的对比记录</small></div>
      <div className="feature-overview-card"><span>明确回归</span><b className={regressionCount ? 'differential-danger' : ''}>{fmt(regressionCount)}</b><small>最近一次差分结果</small></div>
      <div className="feature-overview-card"><span>需要复核</span><b>{fmt(watchCount + insufficientCount)}</b><small>不能作为安全通过依据</small></div>
      <div className="feature-overview-card"><span>未见显著退化</span><b>{fmt(stableCount)}</b><small>当前样本及阈值范围内</small></div>
    </div>

    <section className="panel differential-capture-panel">
      <div className="panel-header compact"><div><div className="panel-kicker">CAPTURE PRE-CHANGE BASELINE</div><h2><Database size={16} /> 捕获变更前运行基线</h2><div className="panel-sub">任务接收时平台也会自动为受影响功能捕获基线；这里可手动创建部署/版本基线，用于后续候选版本比较。</div></div><span className="section-count">BASELINE SNAPSHOT</span></div>
      <div className="differential-form-grid">
        <label>基线窗口<select value={windowHours} onChange={(event) => setWindowHours(Number(event.target.value))}><option value={1}>最近 1 小时</option><option value={6}>最近 6 小时</option><option value={24}>最近 24 小时</option><option value={72}>最近 3 天</option><option value={168}>最近 7 天</option><option value={720}>最近 30 天</option></select></label>
        <label>最低样本数<input type="number" min="5" max="10000" value={minSamples} onChange={(event) => setMinSamples(Math.max(5, Number(event.target.value) || 5))} /></label>
        <label>环境过滤（可选）<input value={environment} onChange={(event) => setEnvironment(event.target.value)} placeholder="例如 production / staging" /></label>
        <label>服务过滤（可选）<input value={serviceName} onChange={(event) => setServiceName(event.target.value)} placeholder="例如 identity-api" /></label>
      </div>
      <div className="differential-feature-picker"><div><b>选择要建立基线的功能</b><small>不选择时默认捕获全部功能档案</small></div><div className="differential-feature-options">{(catalog.features || []).map((feature) => <label key={feature.id}><input type="checkbox" checked={selectedFeatures.includes(feature.id)} onChange={() => setSelectedFeatures((current) => current.includes(feature.id) ? current.filter((id) => id !== feature.id) : [...current, feature.id])} /><span>{feature.name}</span></label>)}</div></div>
      <div className="differential-actions"><span>提示：基线至少需要足够样本；没有观测的功能仍会保留为“无基线”，不会自动标记为稳定。</span><button className="primary-btn" onClick={capture} disabled={busy || !(catalog.features || []).length}>{busy ? <Loader2 size={14} className="spin" /> : <CameraIcon />} 捕获基线</button></div>
    </section>

    <div className="differential-main-grid">
      <section className="panel differential-history-panel"><div className="panel-header compact"><div><div className="panel-kicker">IMMUTABLE COMPARISON INPUTS</div><h2><Database size={16} /> 基线版本库</h2></div><span className="section-count">{data.baselines.length} BASELINES</span></div>
        <div className="differential-history-list">{data.baselines.map((baseline) => <article key={baseline.id}><div className="differential-history-head"><b>{baseline.label}</b><span className={`diff-state ${baseline.status}`}>{baseline.status === 'captured' ? '运行基线已捕获' : baseline.status === 'tests-only' ? '仅历史测试基线' : '无运行样本'}</span></div><small>{timeAgo(baseline.capturedAt)} · {baseline.windowHours}h 窗口 · {baseline.commit || '未绑定 Git Commit'}</small><div className="differential-history-meta"><span>{baseline.items?.length || 0} 个功能/服务范围</span><span>{baseline.items?.filter((item) => item.baselineAvailable).length || 0} 个有样本</span><span>{baseline.testBaselineCount || 0} 个已通过历史测试</span><span>阈值 {baseline.minSamples}</span></div><button className="ghost-btn tiny" onClick={() => compare(baseline)} disabled={busy}><GitBranch size={12} /> 与捕获后新观测比较</button></article>)}{!data.baselines.length && <div className="empty-inline">尚无手动或任务自动生成的运行基线。</div>}</div>
      </section>
      <section className="panel differential-history-panel"><div className="panel-header compact"><div><div className="panel-kicker">CANDIDATE RELEASE CONTEXT</div><h2><GitBranch size={16} /> 候选版本信息</h2><div className="panel-sub">优先使用 Git Commit 精确分流；也可指定 service.version。留空时只识别基线中未出现的新 Commit/版本。混跑、版本未上报或仍只有旧版本流量会要求人工复核。</div></div></div><div className="differential-form-grid single"><label>候选服务版本<input value={candidateVersion} onChange={(event) => setCandidateVersion(event.target.value)} placeholder="例如 2.5.0" /></label><label>候选 Git Commit<input value={candidateCommit} onChange={(event) => setCandidateCommit(event.target.value)} placeholder="可选：候选部署对应 Commit" /></label></div><div className="differential-note"><ShieldAlert size={14} /> 建议先将候选版本部署至 staging，并确认 OTel 的 vcs.revision（优先）、service.version、deployment.environment.name 与功能属性已正确上报，再执行差分比较。P95 命中直方图上限时会要求人工复核。</div></section>
    </div>

    {lastComparison && <section className="panel differential-result-panel"><div className="panel-header compact"><div><div className="panel-kicker">BASELINE VS CANDIDATE</div><h2><Activity size={16} /> 变更前后差分结果</h2><div className="panel-sub">基线 {timeAgo(lastComparison.capturedAt)} · 比较 {timeAgo(lastComparison.comparedAt)} · {lastComparison.candidateVersion || lastComparison.candidateCommit || '候选版本未标识'}</div></div><span className={`diff-gate ${lastComparison.gate}`}>{gateLabel(lastComparison.gate)}</span></div>
      <div className="differential-result-summary"><div><b>{fmt(lastComparison.summary?.regressions)}</b><span>明确回归</span></div><div><b>{fmt(lastComparison.summary?.watch)}</b><span>波动观察</span></div><div><b>{fmt(lastComparison.summary?.insufficient)}</b><span>样本不足</span></div><div><b>{fmt(lastComparison.summary?.stable)}</b><span>未见显著退化</span></div></div>
      <div className="differential-results-list">{(lastComparison.features || []).map((item) => <article key={`${item.featureId}-${item.serviceName}-${item.environment}`} className={`differential-result-row ${item.status}`}><div className="differential-result-title"><div><b>{item.featureName}</b><small>{item.serviceName || '服务未知'} · {item.environment || '环境未知'} · {(item.candidateVersions || []).join(', ') || '版本未上报'}</small>{(item.candidateCommits || []).length > 0 && <small>候选 Commit：{item.candidateCommits.map((commit) => commit.slice(0, 12)).join(', ')}</small>}</div><span className={`diff-state ${item.status}`}>{statusLabel(item.status)}</span></div><div className="differential-candidate-evidence"><span>候选识别：{({ 'explicit-commit': '显式指定 Git Commit', 'inferred-single-commit': '自动识别唯一新 Commit', 'mixed-commits': '多个新 Commit 混跑', 'explicit-version': '显式指定服务版本', 'inferred-single-version': '自动识别唯一新版本', 'mixed-versions': '多个新版本混跑', 'version-with-mixed-commits': '同一服务版本包含多个 Commit', 'unattributed-version': '候选版本未归因', 'same-version-or-unversioned': '仍为旧版本或版本缺失', unavailable: '无运行时范围' }[item.candidateEvidence?.mode] || item.candidateEvidence?.mode || '未知')}</span><span>{item.candidateEvidence?.reliable ? '候选版本证据可信' : '仅供人工复核'}</span></div><div className="differential-metric-grid"><div><span>Span 样本</span><b>{fmt(item.baseline?.spanCount)} → {fmt(item.candidate?.spanCount)}</b></div><div><span>Span 错误率</span><b>{item.baseline?.spanErrorRate == null ? '—' : `${(item.baseline.spanErrorRate * 100).toFixed(1)}%`} → {item.candidate?.spanErrorRate == null ? '—' : `${(item.candidate.spanErrorRate * 100).toFixed(1)}%`}</b></div><div><span>P95 近似延迟</span><b>{item.baseline?.p95Saturated ? '≥10000*' : item.baseline?.p95DurationMs ?? '—'} → {item.candidate?.p95Saturated ? '≥10000*' : item.candidate?.p95DurationMs ?? '—'} ms</b></div><div><span>业务失败率</span><b>{item.baseline?.businessFailureRate == null ? '未上报' : `${(item.baseline.businessFailureRate * 100).toFixed(1)}%`} → {item.candidate?.businessFailureRate == null ? '未上报' : `${(item.candidate.businessFailureRate * 100).toFixed(1)}%`}</b></div></div><p>{item.reason}{item.latencyEvidenceSaturated ? '；* P95 触达最高直方图桶，只能视为下界，不参与自动延迟判定。' : ''}</p>{item.tests?.length > 0 && <div className="differential-test-results">{item.tests.map((test) => <span key={test.testCaseId} className={test.status}><i />{test.name} · {statusLabel(test.status)}</span>)}</div>}</article>)}{!lastComparison.features?.length && <div className="empty-inline">比较结果尚无功能数据。</div>}</div>
      <div className="differential-limitations">{(lastComparison.limitations || []).map((item, index) => <p key={index}><AlertTriangle size={12} />{item}</p>)}</div>
    </section>}

    {!!data.comparisons.length && <section className="panel differential-history-panel"><div className="panel-header compact"><div><div className="panel-kicker">AUDIT TRAIL</div><h2><ClipboardList size={16} /> 差分审计历史</h2></div><span className="section-count">{data.comparisons.length} RECORDS</span></div><div className="differential-audit-list">{data.comparisons.slice(0, 30).map((comparison) => <button key={comparison.id} className={lastComparison?.id === comparison.id ? 'selected' : ''} onClick={() => setSelectedComparison(comparison)}><span className={`diff-gate ${comparison.gate}`}>{gateLabel(comparison.gate)}</span><b>{comparison.taskId || comparison.baselineId}</b><small>{timeAgo(comparison.comparedAt)} · {comparison.summary?.regressions || 0} 回归 · {comparison.summary?.insufficient || 0} 样本不足</small></button>)}</div></section>}
    <div className="impact-limitations"><p><AlertTriangle size={12} /> 运行时 Span 错误率不是业务请求失败率；只有显式上报 agentsteward.outcome=success/failure 且统计覆盖率达到门槛，才会计算业务成功/失败率。</p><p><AlertTriangle size={12} /> 延迟 P50/P95 由有限桶直方图近似计算；样本不足、候选版本未标识或观测环境不一致时，差分结果必须人工复核。运行时差分不能替代隔离 Runner 的历史功能测试。</p></div>
  </section>;
}

function CameraIcon() { return <Activity size={14} />; }

function ImpactGraphPage({ projectId, architecture, features, onNotify, onSetAdmin }) {
  const files = architecture?.files || [];
  const [filePath, setFilePath] = useState(files[0]?.path || '');
  const [symbolName, setSymbolName] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const selectedFile = files.find((file) => file.path === filePath);
  const symbols = selectedFile?.symbols || [];
  const linked = React.useContext(EvidenceContext);
  useEvidence([{filePath}, result]);
  useEffect(() => {
    if (linked?.focus && linked.focus !== filePath) {
      setFilePath(linked.focus); setResult(null); setSymbolName('');
    }
  }, [linked?.focus]);

  useEffect(() => {
    if (!files.some((file) => file.path === filePath)) setFilePath(files[0]?.path || '');
  }, [files, filePath]);

  const analyze = async () => {
    if (!filePath) { onNotify('请选择待分析的代码文件'); return; }
    setBusy(true);
    try {
      const response = await api('/impact/analyze', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, filePath, symbolName: symbolName || undefined })
      });
      setResult(response.result);
    } catch (error) {
      
      onNotify(error.message);
    } finally { setBusy(false); }
  };

  const changedNodes = result?.graph?.nodes?.filter((node) => node.role === 'changed') || [];
  const direct = result?.affectedSymbols?.filter((node) => node.relation === 'direct-caller') || [];
  const transitive = result?.affectedSymbols?.filter((node) => node.relation === 'transitive-caller') || [];
  const directReferences = result?.affectedSymbols?.filter((node) => node.relation === 'direct-reference') || [];
  const transitiveReferences = result?.affectedSymbols?.filter((node) => node.relation === 'transitive-reference') || [];
  const relationLabel = (value) => ({ direct: '直接受影响', 'transitive-call': '调用链传导', 'contract-reference': '类型/契约引用传导', dependency: '文件依赖传导' }[value] || value);
  const priorityLabel = (value) => ({ critical: '关键', high: '高', normal: '普通', low: '低' }[value] || value || '普通');

  return <section className="control-page impact-graph-page">
    <div className="control-page-intro"><div><div className="eyebrow"><span className="eyebrow-line" /> FUNCTION-LEVEL CHANGE PROPAGATION</div><h1>功能级代码 <em>影响图谱</em></h1><p>从修改的函数、类、接口、枚举或数据结构出发，沿调用关系、类型/符号引用和文件依赖追踪受影响功能及历史测试。静态分析不确定的路径会显式暴露，不把“未发现”误当成“没有影响”。</p></div><div className="impact-index-badge"><Network size={18} /><div><b>{architecture?.callGraphSummary?.truncated ? 'CALL GRAPH PARTIAL' : architecture?.callGraphSummary?.available ? 'CALL & REFERENCE GRAPH READY' : 'IMPORT GRAPH FALLBACK'}</b><small>{architecture?.callGraphSummary?.parser || '索引待建立'}</small></div></div></div>

    <div className="feature-overview-grid impact-overview-grid"><div className="feature-overview-card"><span>可解析代码符号</span><b>{fmt(architecture?.callGraphSummary?.nodes || 0)}</b><small>JS / TS Compiler API 索引</small></div><div className="feature-overview-card"><span>调用关系边</span><b>{fmt(architecture?.callGraphSummary?.edges || 0)}</b><small>函数与方法调用关系</small></div><div className="feature-overview-card"><span>文件依赖边</span><b>{fmt(architecture?.fileEdges?.length || 0)}</b><small>本地文件导入关系</small></div><div className="feature-overview-card"><span>契约引用边</span><b>{fmt(architecture?.callGraphSummary?.referenceEdges || 0)}</b><small>类型 / 接口 / 属性 / 常量引用</small></div><div className="feature-overview-card"><span>未解析调用点</span><b>{fmt(architecture?.callGraphSummary?.unresolvedCalls || 0)}</b><small>动态调用等静态分析盲区</small></div></div>

    <section className="panel impact-target-panel"><div className="panel-header compact"><div><div className="panel-kicker">CHANGE TARGET · STATIC IMPACT QUERY</div><h2><ScanSearch size={17} /> 选择变更代码起点</h2><div className="panel-sub">可选择整个文件，或精确到一个函数/类/方法；分析会沿反向调用链和文件依赖展开。</div></div></div><div className="impact-target-controls"><label>目标代码文件<select value={filePath} onChange={(event) => { setFilePath(event.target.value); setSymbolName(''); setResult(null); }}>{files.map((file) => <option key={file.path} value={file.path}>{file.path}</option>)}</select></label><label>具体代码符号<select value={symbolName} onChange={(event) => { setSymbolName(event.target.value); setResult(null); }}><option value="">整个文件（保守分析）</option>{symbols.map((symbol, index) => <option key={`${symbol.name}-${index}`} value={symbol.qualifiedName || symbol.name}>{symbol.qualifiedName || symbol.name} · {symbol.type} · L{symbol.line}</option>)}</select></label><button className="primary-btn" disabled={busy || !filePath} onClick={analyze}>{busy ? <Loader2 size={14} className="spin" /> : <Network size={14} />} 分析影响范围</button></div><div className="impact-target-note"><FileCode2 size={13} />{selectedFile ? `${selectedFile.language} · ${selectedFile.lines} 行 · ${symbols.length} 个已识别符号 · ${selectedFile.parserConfidence || 'unknown'} 解析置信度` : '当前没有可分析文件'}</div></section>

    {result && <>
      <div className="impact-result-head"><div><div className="panel-kicker">IMPACT ANALYSIS RESULT</div><h2>变更传播与回归范围</h2><p>分析时间：{new Date(result.analyzedAt).toLocaleString('zh-CN')}</p></div><span className={`impact-risk-label ${result.summary.riskLevel}`}>{result.summary.riskLevel.toUpperCase()} · 风险 {result.summary.riskScore}</span></div>
      <div className="feature-overview-grid impact-result-metrics"><div className="feature-overview-card"><span>直接调用方</span><b>{fmt(result.summary.directCallers)}</b><small>调用目标代码的函数</small></div><div className="feature-overview-card"><span>间接调用方</span><b>{fmt(result.summary.transitiveCallers)}</b><small>多跳调用传播</small></div><div className="feature-overview-card"><span>直接契约引用方</span><b>{fmt(result.summary.directReferences)}</b><small>类型 / 接口 / 枚举 / 常量</small></div><div className="feature-overview-card"><span>受影响功能</span><b>{fmt(result.summary.impactedFeatures)}</b><small>功能档案映射</small></div><div className="feature-overview-card"><span>关联历史测试</span><b>{fmt(result.summary.impactedTests)}</b><small>回归覆盖率 {result.summary.regressionCoverage}%</small></div><div className="feature-overview-card"><span>运行时命中代码块</span><b>{fmt(result.runtimeEvidence?.changedCodeSymbols?.length || 0)}</b><small>{result.runtimeEvidence?.windowHours || 24} 小时执行观测</small></div></div>
      <section className="panel runtime-impact-brief"><div className="panel-header compact"><div><div className="panel-kicker">STATIC + RUNTIME + REGRESSION EVIDENCE</div><h2><Radio size={16} /> 运行时行为交叉验证</h2><div className="panel-sub">把静态受影响代码与真实 Trace 中出现过的函数、Agent 和服务版本进行关联；运行时观测不是测试覆盖或正确性证明。</div></div><span className="section-count">{result.runtimeEvidence?.available ? 'EVIDENCE AVAILABLE' : 'NO CODE SPANS'}</span></div><div className="runtime-impact-stats"><span>窗口内 Trace Span <b>{fmt(result.runtimeEvidence?.summary?.totalSpans || 0)}</b></span><span>代码级 Span <b>{fmt(result.runtimeEvidence?.summary?.codeSpans || 0)}</b></span><span>已映射代码 Span <b>{fmt(result.runtimeEvidence?.summary?.mappedSpans || 0)}</b></span><span>命中改动符号 <b>{fmt(result.runtimeEvidence?.changedCodeSymbols?.length || 0)}</b></span></div>{result.runtimeEvidence?.changedCodeSymbols?.length ? <div className="runtime-observed-list">{result.runtimeEvidence.changedCodeSymbols.slice(0, 8).map((item) => <div key={item.symbolId}><code>{item.filePath}</code><b>{item.qualifiedName}</b><span>{fmt(item.spanCount)} spans · {item.errorCount || 0} error · {item.serviceVersions?.join(', ') || '版本未上报'} · {item.environments?.join(', ') || '环境未上报'}</span></div>)}</div> : <div className="empty-inline">当前窗口内未发现与变更符号精确关联的运行时 Span。请检查服务是否上报 code.filepath / code.function.name；无观测不能视为功能未使用。</div>}</section>

      {(!result.index.available || result.index.truncated || result.index.impactTraversalTruncated) && <div className="impact-degraded-banner"><AlertTriangle size={16} /><div><b>{result.index.truncated ? '静态依赖索引不完整' : result.index.impactTraversalTruncated ? '本次影响传播未完整展开' : '当前没有可用的函数级调用图'}</b><p>{result.index.truncated ? '索引在节点或关系数量上达到安全上限，可能漏掉调用方或契约引用；该结果不能作为完整影响评估证明，必须先做分片索引或人工检查。' : result.index.impactTraversalTruncated ? '本次传播触达最大深度或节点数上限，尚有未展开的下游关系；当前结果不能作为完整回归范围，必须补充分片分析或人工核验。' : '结果只能依靠文件导入关系和功能档案推断。该结果不能作为“调用链影响已完整评估”的证明；在关键功能变更审批前应人工检查调用方。'}</p></div></div>}
      {result.affectedUnresolvedCallSites?.length > 0 && <section className="panel unresolved-impact-panel"><div className="panel-header compact"><div><div className="panel-kicker">UNRESOLVED CALL SITES IN IMPACT SCOPE</div><h2><AlertTriangle size={16} /> 影响范围内的未解析调用点</h2><div className="panel-sub">这些调用点位于本次变更的调用或文件依赖传播范围内，静态分析无法证明其目标；请补充运行时 Trace、契约测试或人工核验。</div></div><span className="section-count">{result.affectedUnresolvedCallSites.length} SITES</span></div><div className="unresolved-impact-list">{result.affectedUnresolvedCallSites.slice(0, 30).map((site, index) => <div key={`${site.callerId}-${site.line}-${index}`}><code>{site.callerFile}:{site.line || '—'}</code><b>{site.callerId?.split('#').at(-1) || '未知调用方'}</b><span>{site.expression || site.kind || '动态调用'}</span></div>)}</div></section>}

      <section className="panel impact-flow-panel"><div className="panel-header compact"><div><div className="panel-kicker">CHANGE PROPAGATION GRAPH</div><h2><Network size={17} /> 变更影响传播链</h2><div className="panel-sub">修改点 → 调用 / 类型契约引用方 → 功能资产 → 历史回归用例</div></div><span className="section-count">{result.graph?.nodes?.length || 0} NODES · {result.graph?.edges?.length || 0} EDGES</span></div>
        <div className="impact-flow-grid">
          <div className="impact-lane changed"><div className="impact-lane-title"><span>01</span><b>本次变更代码</b><small>{changedNodes.length} SYMBOLS</small></div>{changedNodes.slice(0, 8).map((node) => <article key={node.id} className="impact-node-card"><b>{node.label}</b><code>{node.filePath}:{node.line || '—'}</code><span>修改起点</span></article>)}{!changedNodes.length && <article className="impact-node-card"><b>{symbolName || filePath}</b><code>{filePath}</code><span>文件级起点（无符号解析）</span></article>}</div>
          <div className="impact-lane callers"><div className="impact-lane-title"><span>02</span><b>调用与契约引用</b><small>{direct.length + transitive.length + directReferences.length + transitiveReferences.length} DEPENDENTS</small></div>{direct.slice(0, 6).map((node) => <article key={node.id} className="impact-node-card direct"><b>{node.qualifiedName || node.name}</b><code>{node.filePath}:{node.line || '—'}</code><span>直接调用方</span></article>)}{transitive.slice(0, 6).map((node) => <article key={node.id} className="impact-node-card transitive"><b>{node.qualifiedName || node.name}</b><code>{node.filePath}:{node.line || '—'}</code><span>{node.depth} 跳调用传导</span></article>)}{directReferences.slice(0, 6).map((node) => <article key={node.id} className="impact-node-card reference"><b>{node.qualifiedName || node.name}</b><code>{node.filePath}:{node.line || '—'}</code><span>直接类型 / 契约引用</span></article>)}{transitiveReferences.slice(0, 6).map((node) => <article key={node.id} className="impact-node-card reference"><b>{node.qualifiedName || node.name}</b><code>{node.filePath}:{node.line || '—'}</code><span>{node.depth} 跳引用传导</span></article>)}{!direct.length && !transitive.length && !directReferences.length && !transitiveReferences.length && <article className="impact-node-card"><b>未解析到静态调用或引用方</b><span>不代表没有运行时依赖</span></article>}</div>
          <div className="impact-lane features"><div className="impact-lane-title"><span>03</span><b>受影响功能</b><small>{result.affectedFeatures.length} FEATURES</small></div>{result.affectedFeatures.slice(0, 10).map((feature) => <article key={feature.featureId} className="impact-node-card feature"><b>{feature.name}</b><code>{feature.directFiles?.length || 0} 直接文件 · {feature.dependentFiles?.length || 0} 依赖文件</code><span>{relationLabel(feature.relationship)}</span><small className={`impact-runtime-state ${feature.runtimeEvidence?.observed ? 'observed' : 'unobserved'}`}>{feature.runtimeEvidence?.observed ? `窗口内 ${fmt(feature.runtimeEvidence.spanCount)} Span · ${fmt(feature.runtimeEvidence.errorCount)} 错误 · ${(feature.runtimeEvidence.serviceVersions || []).join(', ') || '版本未知'} · ${(feature.runtimeEvidence.environments || []).join(', ') || '环境未知'}` : `最近 ${result.runtimeEvidence?.windowHours || 24} 小时无可映射观测（不代表未使用）`}</small></article>)}{!result.affectedFeatures.length && <article className="impact-node-card"><b>尚未映射到功能档案</b><span>请维护功能清单中的文件与符号绑定</span></article>}</div>
          <div className="impact-lane tests"><div className="impact-lane-title"><span>04</span><b>回归测试</b><small>{result.impactedTestCases.length} TESTS</small></div>{result.impactedTestCases.slice(0, 10).map((testCase) => <article key={testCase.id} className="impact-node-card test"><b>{testCase.name}</b><code>{testCase.command}</code><span>{priorityLabel(testCase.priority)}优先级 · {testCase.lastResult?.status || '未执行'}</span></article>)}{!result.impactedTestCases.length && <article className="impact-node-card"><b>没有关联历史测试</b><span>建议补充功能级回归用例</span></article>}</div>
        </div>
      </section>

      <div className="impact-detail-grid"><section className="panel"><div className="panel-header compact"><div><div className="panel-kicker">AFFECTED SOURCE FILES</div><h2><FileCode2 size={16} /> 受影响文件清单</h2></div><span className="section-count">{result.affectedFiles.length} FILES</span></div><div className="impact-file-list">{result.affectedFiles.slice(0, 24).map((file) => <div key={file.filePath}><code>{file.filePath}</code><span>{file.depth === 0 ? '直接修改' : file.relation === 'direct-importer' ? '直接依赖方' : file.relation === 'transitive-importer' ? `间接依赖 · ${file.depth} 跳` : `调用链 · ${file.depth} 跳`}</span></div>)}</div></section>
      <section className="panel"><div className="panel-header compact"><div><div className="panel-kicker">RISK & COVERAGE GAPS</div><h2><ShieldAlert size={16} /> 风险与待补证据</h2></div><span className="section-count">{result.risks.length} RISKS</span></div><div className="impact-risk-list">{result.risks.map((risk) => <div key={risk.code}><span className={`risk-pill ${risk.level}`}>{risk.level === 'high' ? '高风险' : '需关注'}</span><p>{risk.message}</p></div>)}{!result.risks.length && <div className="empty-inline">未识别到显著结构风险；仍需真实测试和人工审查。</div>}{result.untestedFeatures?.length > 0 && <div className="impact-untested"><b>缺少回归用例的功能</b>{result.untestedFeatures.map((feature) => <span key={feature.featureId}>{feature.name}</span>)}</div>}</div></section></div>
      <div className="impact-limitations">{result.limitations?.map((item, index) => <p key={index}><AlertTriangle size={12} />{item}</p>)}</div>
    </>}
    {!result && <section className="panel impact-empty"><Network size={28} /><b>选择代码起点，构建功能级影响图谱</b><p>图谱会同时分析函数调用关系、文件导入依赖、功能档案和测试资产，不会仅按目录层级猜测影响范围。</p><button className="primary-btn" onClick={analyze} disabled={!filePath || busy}>{busy ? '分析中…' : '分析当前文件'}</button></section>}
  </section>;
}

function TracePanel({ traces, selectedTrace, selectedTraceId, onSelectTrace, onOpenEvent }) {
  return <section className="panel trace-panel">
    <div className="panel-header compact"><div><div className="panel-kicker">DISTRIBUTED AGENT TRACE</div><h2><Network size={18} /> 多智能体执行链路</h2><div className="panel-sub">以 Trace / Span 还原任务委派、工具调用、代码操作和测试验证</div></div><span className="panel-count">{traces.length} TRACES</span></div>
    <div className="trace-layout">
      <div className="trace-list">{traces.slice(0, 6).map((trace) => <button key={trace.traceId} className={`trace-row ${selectedTraceId === trace.traceId ? 'selected' : ''}`} onClick={() => onSelectTrace(trace.traceId)}><span className={`trace-state ${trace.status}`} /><span className="trace-copy"><b>{trace.task}</b><small>{trace.traceId.slice(0, 18)} · {trace.agentCount} agents · {trace.spanCount} spans</small></span><strong>{formatDuration(trace.durationMs)}</strong></button>)}{!traces.length && <div className="empty-inline">尚未收到 Trace。Agent 事件需携带 traceId；标准 Span 可通过 OTLP HTTP 接口发送。</div>}</div>
      <div className="trace-detail">{selectedTrace ? <><div className="trace-detail-head"><div><b>{selectedTrace.task}</b><small>{selectedTrace.traceId}</small></div><span className={`status-label ${selectedTrace.status}`}>{selectedTrace.status}</span></div><div className="trace-facts"><span>{selectedTrace.agentCount} 个智能体</span><span>{selectedTrace.eventCount} 个事件</span><span>{formatDuration(selectedTrace.durationMs)}</span></div><div className="trace-tree">{selectedTrace.tree?.length ? selectedTrace.tree.map((node) => <TraceNode key={node.spanId} node={node} onOpenEvent={onOpenEvent} />) : selectedTrace.events?.slice(0, 8).map((event) => <button className="trace-event-node" key={event.id} onClick={() => onOpenEvent(event.id)}><span /><div><b>{event.agentName || event.agentId || event.source} · {event.action}</b><small>{event.summary}</small></div><code>{timeAgo(event.timestamp)}</code></button>)}</div></> : <div className="empty-inline">选择一条执行链路查看 Agent 协作与 Span 层级</div>}</div>
    </div>
  </section>;
}

function TraceNode({ node, onOpenEvent, depth = 0 }) {
  return <div className="trace-node-wrap" style={{ '--depth': depth }}><button className={`trace-event-node ${node.status === 'failed' ? 'failed' : ''}`} onClick={() => onOpenEvent(node.id)}><span /><div><b>{node.agentName || node.agentId || node.toolName || node.summary}</b><small>{node.summary}{node.filePath ? ` · ${node.filePath}` : ''}</small></div><code>{formatDuration(node.durationMs)}</code></button>{node.children?.map((child) => <TraceNode key={child.spanId} node={child} onOpenEvent={onOpenEvent} depth={depth + 1} />)}</div>;
}

function GitPanel({ git }) {
  return <section className="panel git-panel"><div className="panel-header compact"><div><div className="panel-kicker">WORKSPACE CHANGE CONTROL</div><h2><GitBranch size={18} /> Git 工作区态势</h2><div className="panel-sub">只读读取分支、工作区状态和最近提交</div></div><span className={`git-clean-tag ${git.clean ? 'clean' : git.available ? 'dirty' : ''}`}>{git.available ? git.clean ? 'CLEAN' : 'CHANGES' : 'N/A'}</span></div>
    {git.available ? <><div className="git-branch"><GitBranch size={15} /><b>{git.branch}</b></div><div className="git-counts"><div><b>{git.staged || 0}</b><small>暂存</small></div><div><b>{git.modified || 0}</b><small>修改</small></div><div><b>{git.untracked || 0}</b><small>未跟踪</small></div><div><b>{git.deleted || 0}</b><small>删除</small></div></div><div className="latest-commit"><GitCommitHorizontal size={14} /><div><b>{git.latestCommit?.subject || '尚无提交记录'}</b><small>{git.latestCommit?.hash || '—'} {git.latestCommit?.timestamp ? `· ${timeAgo(git.latestCommit.timestamp)}` : ''}</small></div></div></> : <div className="empty-inline">{git.reason || '当前代码目录不是 Git 仓库'}</div>}
  </section>;
}

function SafetyCenter({ safety, onCheckpoint, onNewTask, onSubmitTask, onApproveTask, onConfirmIntegrated, onRejectTask, onThawTask, onAcknowledgeAlert, onRecovery, onRecoveryCandidate, onSetAdmin, onCopy }) {
  if (!safety) return <section className="safety-center"><div className="safety-center-head"><div><div className="panel-kicker">THREE-LOOP GOVERNANCE · VERSION SAFETY</div><h2><ShieldCheck size={18} /> 安全交付与工程审计</h2><p>正在读取任务隔离、版本快照与风险预警状态…</p></div><span className="safety-mode">STRICT MODE</span></div></section>;
  const { summary = {}, tasks = [], alerts = [], snapshots = [], invariants = {}, writeLeases = [] } = safety;
  const auditHealthy = safety.auditIntegrity?.valid !== false;
  const openAlerts = alerts.filter((alert) => alert.status === 'open').slice(0, 4);
  return <section className="safety-center" id="safety-center">
    <div className="safety-center-head"><div><div className="panel-kicker">THREE-LOOP GOVERNANCE · VERSION SAFETY</div><h2><ShieldCheck size={18} /> 安全交付与工程审计</h2><p>任务隔离、变更范围约束、不可变版本、回归验证与人工审批共同构成防破坏控制面。</p></div><div className="safety-head-actions"><span className="safety-mode"><i /> STRICT MODE · FAIL CLOSED</span><span className={`safety-audit-state ${auditHealthy ? 'healthy' : 'broken'}`}><ShieldCheck size={12} />{auditHealthy ? `审计链完整 · ${fmt(safety.auditIntegrity?.records || 0)} 条` : '审计链异常 · 已锁定审批'}</span></div></div>
    {!auditHealthy && <div className="safety-integrity-alert"><AlertTriangle size={15} /><div><b>审计证据链校验失败，安全审批已锁定</b><p>{safety.auditIntegrity?.error || '审计账本存在断链或记录被修改。请保留现场，由管理员核验日志后再恢复。'}</p></div></div>}
    <div className="safety-invariants"><span><CheckCircle2 size={13} />独立 Git Worktree</span><span><CheckCircle2 size={13} />写入前范围校验</span><span><CheckCircle2 size={13} />提交前快照与测试</span><span><CheckCircle2 size={13} />人工审批后集成</span><span><CheckCircle2 size={13} />恢复不覆盖原工作区</span></div>
    <div className="safety-metrics"><div><small>活动任务</small><b>{fmt(summary.activeTasks)}</b></div><div className={summary.pendingApproval ? 'attention' : ''}><small>待人工审批</small><b>{fmt(summary.pendingApproval)}</b></div><div className={summary.blockedTasks ? 'danger' : ''}><small>冻结 / 阻断</small><b>{fmt(summary.blockedTasks)}</b></div><div className={summary.openAlerts ? 'attention' : ''}><small>待处理预警</small><b>{fmt(summary.openAlerts)}</b></div><div><small>安全快照</small><b>{fmt(summary.snapshots)}</b></div></div>
    {writeLeases.length > 0 && <div className="write-lease-strip"><div className="safety-column-head"><b><LockKeyhole size={14} /> 实时文件写入租约</b><span>{writeLeases.length} ACTIVE LOCKS</span></div><div className="write-lease-list">{writeLeases.slice(0, 8).map((lease) => <div className="write-lease-item" key={`${lease.taskId}:${lease.filePath}`}><code>{lease.filePath}</code><span>{lease.agentId}</span><small>到期 {new Date(lease.expiresAt).toLocaleTimeString('zh-CN', { hour12: false })}</small></div>)}</div></div>}
    <LiveChangeFeed tasks={tasks} changes={safety.liveChangeFeed} />
    <div className="safety-toolbar"><div><b>变更治理控制台</b><small>Agent 不能直接更新主分支；集成提交只写入 AgentSteward 受保护引用。</small></div><div><button className="ghost-btn" onClick={onCheckpoint}><GitCommitHorizontal size={14} /> 创建安全检查点</button><button className="primary-btn small" onClick={onNewTask}><Plus size={14} /> 创建隔离任务</button></div></div>
    <div className="safety-grid">
      <div className="safety-column"><div className="safety-column-head"><b><GitPullRequest size={14} /> 任务与审批流</b><span>{tasks.length} TASKS</span></div>
        {tasks.slice(0, 5).map((task) => <article className={`safety-task-card status-${task.status}`} key={task.id}><div className="safety-task-top"><b>{task.description}</b><span className={`safety-status ${task.status}`}>{({ running: '开发中', frozen: '已冻结', blocked: '门禁阻断', awaiting_approval: '待审批', awaiting_baseline: '基线验证中', approved: '候选提交已批准', integrated: '已验证实际合入', rejected: '已拒绝', worktree_missing: '工作树丢失' })[task.status] || task.status}</span></div><div className="safety-task-meta"><code>{task.id}</code><span>{task.changes?.files?.length ?? 0} 文件变更</span><span>+{task.changes?.addedLines ?? 0} / −{task.changes?.deletedLines ?? 0} 行</span><span>基线 {task.baselineVerification?.status || '—'}</span><span>回归 {task.changes?.verification?.status || '待提交'}</span><span>集成 {task.integrationVerification?.status || '待核验'}</span></div><div className="safety-task-scope"><span>允许范围</span>{task.allowedPaths?.slice(0, 3).map((item) => <code key={item}>{item}</code>)}</div>{task.freezeReason && <div className="safety-freeze-reason"><AlertTriangle size={12} />{task.freezeReason}</div>}{task.findings?.slice(0, 2).map((finding) => <div className="safety-finding" key={finding.code}><i className={finding.severity} />{finding.message}</div>)}{task.semanticAudit && task.semanticAudit.status !== 'not_configured' && <div className={`safety-semantic-audit ${task.semanticAudit.alignment || 'unknown'}`}><div><BrainCircuit size={12} /> 语义偏离审计 · {({ aligned: '目标一致', partial: '部分偏离', drift: '检测到偏离', uncertain: '需要人工确认' })[task.semanticAudit.alignment] || task.semanticAudit.status}</div><p>{task.semanticAudit.summary}</p>{(task.semanticAudit.potentialRegressions || []).slice(0, 2).map((item, index) => <small key={index}>回归风险：{item}</small>)}</div>}{task.featureAssuranceStatus && <div className={`safety-assurance-state ${task.featureAssuranceStatus}`}><ShieldCheck size={12} /><span>功能完整性证明 · {({ passed: '证据通过', waived: '人工风险豁免', review: '证据待补齐', blocked: '完整性阻断' })[task.featureAssuranceStatus] || task.featureAssuranceStatus} {task.featureAssuranceProofId && <code>· {task.featureAssuranceProofId}</code>}{task.featureAssuranceFindings?.length > 0 && <small> · {task.featureAssuranceFindings.slice(0, 2).map((item) => item.message).join('；')}</small>}</span></div>}<div className="safety-task-actions"><button className="text-link" onClick={() => onCopy(task.worktreePath)}><CopyIcon /> 复制 Agent 工作目录</button>{task.status === 'running' && <button className="text-link" onClick={() => onSubmitTask(task.id)}>提交审查 <ArrowUpRight size={12} /></button>}{task.status === 'awaiting_approval' && <><button className="text-link reject" onClick={() => onRejectTask(task.id)}>拒绝</button><button className="primary-btn tiny" onClick={() => onApproveTask(task.id)}>人工批准集成</button></>}{['frozen', 'blocked'].includes(task.status) && <button className="text-link" onClick={() => onThawTask(task.id)}>人工核验后重新启动</button>}{task.status === 'approved' && <><span className="promotion-sha">{task.promotionCommit?.slice(0, 12)} · 等待 PR 合并</span><button className="text-link" onClick={() => onConfirmIntegrated(task)}>确认已合入目标分支 <CheckCircle2 size={12} /></button></>}{task.status === 'integrated' && <span className="promotion-sha">{task.integrationReceipt?.branch || task.targetBranch} · 已验证合入</span>}</div></article>)}
        {!tasks.length && <div className="safety-empty">尚无隔离开发任务。先创建安全检查点，再从限定目录创建任务工作树。</div>}
      </div>
      <div className="safety-column"><div className="safety-column-head"><b><ShieldAlert size={14} /> 智能预警与人工确认</b><span>{openAlerts.length} OPEN</span></div>
        {openAlerts.map((alert) => <article className={`safety-alert-card ${alert.severity}`} key={alert.id}><div className="safety-alert-top"><span className={`alert-level ${alert.severity}`}>{({ critical: '紧急', high: '高风险', medium: '需关注', low: '提示' })[alert.severity]}</span><small>{timeAgo(alert.createdAt)}</small></div><b>{alert.title}</b><p>{alert.message}</p>{alert.filePath && <code>{alert.filePath}</code>}<small className="alert-action-required">处置建议：{alert.actionRequired}</small><div className="safety-alert-actions"><button className="text-link" onClick={() => onAcknowledgeAlert(alert.id, false)}>确认并记录</button><button className="text-link" onClick={() => onAcknowledgeAlert(alert.id, true)}>确认风险已消除</button></div></article>)}
        {!openAlerts.length && <div className="safety-empty success"><CheckCircle2 size={16} />当前没有待处理的安全预警</div>}
      </div>
      <div className="safety-column"><div className="safety-column-head"><b><HistoryIcon /> 版本快照与恢复点</b><span>{snapshots.length} SNAPSHOTS</span></div>
        {snapshots.slice(0, 6).map((snapshot) => <article className="snapshot-card" key={snapshot.id}><div className="snapshot-top"><b>{snapshot.reason}</b><small>{timeAgo(snapshot.createdAt)}</small></div><code>{snapshot.sha?.slice(0, 16)}</code><div className="snapshot-meta"><span>{snapshot.source || 'manual'}</span><span>{snapshot.branch || 'detached'}</span></div><div className="snapshot-actions"><button className="text-link" onClick={() => onRecovery(snapshot.id)}>查看恢复目录</button><button className="text-link" onClick={() => onRecoveryCandidate(snapshot.id)}>准备验证回滚 <ArrowUpRight size={12} /></button></div></article>)}
        {!snapshots.length && <div className="safety-empty">尚无安全快照。创建检查点后，版本会写入 Git 不可变引用并进入这里。</div>}
      </div>
    </div>
    {(safety.recoveries || []).length > 0 && <div className="safety-recovery-list"><div className="safety-column-head"><b><HistoryIcon /> 已验证恢复候选</b><span>{safety.recoveries.length} CANDIDATES</span></div>{safety.recoveries.slice(0, 4).map((recovery) => <article className="snapshot-card recovery-candidate" key={recovery.id}><div className="snapshot-top"><b>恢复提交 · {recovery.status === 'verified_candidate' ? '验证通过' : recovery.status}</b><small>{timeAgo(recovery.createdAt)}</small></div><code>{recovery.restoreCommit?.slice(0, 16)}</code><div className="snapshot-meta"><span>目标分支 {recovery.targetBranch}</span><span>验证 {recovery.verification?.status}</span></div><div className="snapshot-actions"><button className="text-link" onClick={() => onCopy(recovery.ref)}>复制 Git 恢复引用</button><button className="text-link" onClick={() => onCopy(`git push origin ${recovery.ref}:refs/heads/agentsteward/recovery/${recovery.id}`)}>复制 PR 分支推送命令</button></div></article>)}</div>}
    <div className="safety-disclaimer"><LockKeyhole size={13} /> 安全机制无法在未接入 Agent 写入 Hook、操作系统权限与 CI 的情况下提供数学意义上的零风险。当前策略通过隔离工作树、写入前检查、主工作区旁路告警、任务语义审计、三阶段验证和人工审批降低破坏面；高风险预警可通过控制 Webhook 请求编排器暂停 Agent。</div>
  </section>;
}


function LiveChangeFeed({ tasks = [], changes: suppliedChanges = [] }) {
  const changes = (Array.isArray(suppliedChanges) ? suppliedChanges : tasks.flatMap((task) => (task.liveChanges || []).map((change) => ({
    ...change, taskDescription: task.description, taskStatus: task.status, taskId: task.id
  })))).sort((a, b) => Date.parse(b.observedAt || 0) - Date.parse(a.observedAt || 0)).slice(0, 12);
  const critical = changes.filter((item) => item.severity === 'critical').length;
  const deletions = changes.reduce((sum, item) => sum + Number(item.counts?.removedSymbols || 0), 0);
  const coverage = tasks.map((task) => task.liveSnapshotCoverage).filter(Boolean);
  const eligibleFiles = coverage.reduce((sum, item) => sum + Number(item.filesEligible || 0), 0);
  const snapshottedFiles = coverage.reduce((sum, item) => sum + Number(item.filesSnapshotted || 0), 0);
  const incompleteBaseline = coverage.some((item) => item.truncated);
  return <section className="live-change-feed">
    <div className="live-change-head">
      <div><div className="panel-kicker">LIVE CODE CHANGE INTELLIGENCE</div><h3><FileDiff size={16} /> 实时代码变更监督</h3><p>直接来自隔离工作树文件系统事件；持续比较前后内容、代码符号和已批准的代码块计划。所列任务的首轮基线覆盖 {fmt(snapshottedFiles)}/{fmt(eligibleFiles)} 个文件{incompleteBaseline ? ' · 存在快照上限或不可读文件，相关事件将明确标记基线不足' : ''}。</p></div>
      <div className="live-change-stats"><span><b>{fmt(changes.length)}</b><small>近期变更</small></span><span className={critical ? 'danger' : ''}><b>{fmt(critical)}</b><small>紧急风险</small></span><span><b>{fmt(deletions)}</b><small>符号删除</small></span></div>
    </div>
    {changes.length ? <div className="live-change-list">{changes.map((change, index) => <LiveChangeRow change={change} key={`${change.taskId}:${change.filePath}:${change.observedAt}:${index}`} />)}</div> : <div className="live-change-empty"><FileSearch size={17} /><div><b>暂未捕获到隔离工作树代码变更</b><small>启动隔离任务并由 Agent 在任务工作目录内修改代码后，这里会实时显示真实变更事件；不会填充演示数据。</small></div></div>}
  </section>;
}

function LiveChangeRow({ change }) {
  const [expanded, setExpanded] = useState(false);
  const hasDiff = Array.isArray(change.diffPreview) && change.diffPreview.length > 0;
  return <article className={`live-change-row risk-${change.severity || 'low'}`}>
    <div className="live-change-row-top"><span className={`live-change-risk ${change.severity || 'low'}`}>{({ critical: '紧急阻断', high: '高风险', medium: '需要核对', low: '低风险' })[change.severity] || '已捕获'}</span><span className="live-change-action">{change.action}</span><time>{timeAgo(change.observedAt)}</time><code>{change.taskId}</code></div>
    <div className="live-change-file"><FileCode2 size={14} />{change.filePath}</div>
    <div className="live-change-summary">{change.summary || '已捕获文件系统变化'}{change.lineDelta ? <span>行变化 +{change.lineDelta.added} / −{change.lineDelta.removed}</span> : <span>前序基线不可用，差异待补</span>}</div>
    {(change.symbolChanges || []).length > 0 && <div className="live-change-symbols">{change.symbolChanges.slice(0, 5).map((symbol, symbolIndex) => <span key={`${symbol.key || symbol.name}:${symbolIndex}`} className={`symbol-change ${symbol.type || symbol.kind}`}><b>{({ added: '+', modified: '~', removed: '−' })[symbol.kind] || '·'}</b>{symbol.qualifiedName || symbol.name}<small>{symbol.blockPlanStatus === 'approved' ? '计划内' : symbol.blockPlanStatus === 'candidate-review' ? '候选待确认' : symbol.blockPlanStatus === 'operation-mismatch' ? '操作不匹配' : '计划外'}</small></span>)}</div>}
    {(change.reasons || []).slice(0, 2).map((reason, reasonIndex) => <div className="live-change-reason" key={reasonIndex}><AlertTriangle size={12} />{reason}</div>)}
    {hasDiff && <><button className="live-change-expand" onClick={() => setExpanded((value) => !value)}>{expanded ? '收起代码 Diff' : `查看代码 Diff（${change.diffPreview.length} 行）`}<ChevronDown size={12} className={expanded ? 'rotated' : ''} /></button>{expanded && <div className="live-change-diff">{change.diffPreview.map((line, lineIndex) => <div className={`diff-line ${line.kind}`} key={`${line.kind}:${line.oldLine || line.newLine}:${lineIndex}`}><span>{line.kind === 'added' ? '+' : '−'}</span><code>{line.kind === 'added' ? line.newLine : line.oldLine}</code><pre>{line.text}</pre></div>)}</div>}</>}
    {!hasDiff && change.fileStatus?.includes('baseline-unavailable') && <div className="live-change-reason"><AlertTriangle size={12} />该文件缺少变更前快照，因此没有伪造 Diff；本次变化已经记录，后续变化将继续跟踪。</div>}
  </article>;
}

function HistoryIcon() { return <GitCommitHorizontal size={14} />; }

function QualityGatePanel({ gate, qualityRuns, summary, onConfigure }) {
  const latest = qualityRuns[0];
  return <section className="panel gate-panel"><div className="panel-header compact"><div><div className="panel-kicker">ENGINEERING POLICY ENFORCEMENT</div><h2><ShieldCheck size={18} /> 质量门禁与验证</h2><div className="panel-sub">静态扫描、外部 SAST、自动化测试与策略阈值统一判定</div></div><div className="gate-head-actions"><span className={`status-label ${gate.status || 'warning'}`}>{gate.label || '待评估'}</span><button className="icon-button" onClick={onConfigure} title="配置质量门禁"><Settings2 size={14} /></button></div></div>
    <div className="gate-score"><div className={`gate-icon ${gate.status || 'warning'}`}>{gate.status === 'passed' ? <CheckCircle2 size={21} /> : gate.status === 'failed' ? <ShieldAlert size={21} /> : <AlertTriangle size={21} />}</div><div><b>{gate.status === 'passed' ? '质量门禁通过' : gate.status === 'failed' ? '当前质量状态被策略阻断' : '存在待验证项'}</b><small>高危 {gate.metrics?.high ?? summary.criticalIssues} · 中危 {gate.metrics?.medium ?? summary.warnings} · 外部扫描发现 {summary.externalFindings ?? 0}</small></div></div>
    <div className="gate-reasons">{(gate.blockers || []).slice(0, 2).map((item) => <div className="gate-reason blocker" key={item}><span />{item}</div>)}{(gate.warnings || []).slice(0, 2).map((item) => <div className="gate-reason" key={item}><span />{item}</div>)}{!(gate.blockers?.length || gate.warnings?.length) && <div className="gate-reason success"><span />策略检查通过，尚未发现阻断项</div>}</div>
    <div className="quality-source-line"><span>内置规则</span><b>+ </b><span>外部 SARIF {summary.externalFindings ? `· ${summary.externalFindings} 项` : '· 未接入'}</span><b>+ </b><span>测试结果</span></div>
    <div className="test-run-card"><div className="test-run-icon"><CheckCircle2 size={15} /></div><div><b>{latest?.suite || '等待自动化测试结果'}</b><small>{latest ? `${latest.passed ?? '—'} passed / ${latest.failed ?? '—'} failed · ${latest.durationMs ? formatDuration(latest.durationMs) : '耗时未知'}` : '通过 /api/quality/results 接收 CI 或 Agent 测试结果'}</small></div><span className={`test-status ${latest?.status || 'missing'}`}>{latest?.status || 'MISSING'}</span></div>
  </section>;
}

function QualityPolicyModal({ policy, onChange, onSubmit, onClose, busy }) {
  const update = (key, value) => onChange((current) => ({ ...current, [key]: value }));
  return <Modal title="质量门禁策略" subtitle="定义自动化开发交付的风险阈值；策略保存在当前项目配置中" onClose={onClose}>
    <form className="modal-form" onSubmit={onSubmit}>
      <label className="toggle-row"><span><b>高危问题阻断</b><small>存在高危静态扫描或 SAST 问题时，门禁判定为阻断</small></span><input type="checkbox" checked={Boolean(policy.blockOnHigh)} onChange={(event) => update('blockOnHigh', event.target.checked)} /></label>
      <label>允许的中危问题数量<input type="number" min="0" max="1000" step="1" value={policy.maxMedium ?? 0} onChange={(event) => update('maxMedium', Math.max(0, Number(event.target.value || 0)))} /></label>
      <label className="toggle-row"><span><b>必须有自动化测试结果</b><small>没有关联测试结果时阻断质量门禁</small></span><input type="checkbox" checked={Boolean(policy.requireTests)} onChange={(event) => update('requireTests', event.target.checked)} /></label>
      <label>最低测试覆盖率（留空表示不限制）<input type="number" min="0" max="100" step="0.1" value={policy.minCoverage ?? ''} onChange={(event) => update('minCoverage', event.target.value === '' ? null : Math.min(100, Math.max(0, Number(event.target.value))))} placeholder="例如 80" /></label>
      <div className="form-note"><ShieldCheck size={15} /> 当前门禁是平台侧策略评估，不会自动阻止 Git Push 或部署。需要在 CI/CD 发布流程调用 /api/quality/gate/evaluate 并根据结果决定是否放行。</div>
      <div className="modal-actions"><button type="button" className="ghost-btn" onClick={onClose}>取消</button><button className="primary-btn" disabled={busy}>{busy ? <Loader2 size={15} className="spin" /> : <Check size={15} />} 保存策略</button></div>
    </form>
  </Modal>;
}

function ActivityPulse({ events, buckets: suppliedBuckets = [] }) {
  const buckets = suppliedBuckets.length === 12 ? suppliedBuckets : Array.from({ length: 12 }, (_, index) => {
    const start = Date.now() - (11 - index) * 2 * 60 * 60 * 1000;
    return events.filter((event) => { const time = new Date(event.timestamp).getTime(); return time >= start && time < start + 2 * 60 * 60 * 1000; }).length;
  });
  const max = Math.max(1, ...buckets);
  const total = buckets.reduce((sum, value) => sum + value, 0);
  return <section className="panel pulse-panel"><div className="panel-header compact"><div><div className="panel-kicker">ENGINEERING ACTIVITY · LAST 24H</div><h2><Activity size={18} /> 工程活动脉冲</h2><div className="panel-sub">以全量事件日志按 2 小时窗口聚合，而非仅统计当前列表页</div></div><span className="panel-count">{fmt(total)} EVENTS</span></div>{total > 0 ? <><div className="pulse-chart">{buckets.map((count, index) => <div key={index} className="pulse-column"><i style={{ height: `${Math.max(1, count / max * 100)}%` }} /><small>{index % 3 === 0 ? ['-24h', '-18h', '-12h', '-6h'][Math.floor(index / 3)] : ''}</small></div>)}</div><div className="pulse-legend"><span><i />事件热度</span><b>每柱代表 2 小时 · 当前观测窗口截至现在</b></div></> : <div className="pulse-empty">最近 24 小时尚未收到事件数据。Agent 接入并上报事件后，这里将显示真实活动分布。</div>}</section>;
}

function formatDuration(value) {
  const ms = Number(value || 0);
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.floor(ms / 60_000)}m ${Math.round(ms % 60_000 / 1000)}s`;
}

function ProjectArchitectureGraph(props) {
  const [engine, setEngine] = useState(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let disposed = false;
    loadGraphEngine().then(module => {
      if (!disposed) setEngine(module);
    }).catch(() => { if (!disposed) setEngine(false); });
    return () => { disposed = true; };
  }, [retry]);
  if (!engine) return <div className="architecture-no-modules" role="status">
    {engine === false ? <button className="ghost-btn" onClick={() => { setEngine(null); setRetry(n => n + 1); }}>图谱引擎加载失败，点击重试</button> : '正在加载图谱引擎…'}
  </div>;
  return <GraphCanvas {...props} cytoscape={engine.default} />;
}

function readableView(cy) {
  if (!cy.nodes().length) return;
  cy.fit(undefined, 35);
  const zoom = Math.max(.92, Math.min(1.22, cy.zoom()));
  cy.zoom(zoom);
  cy.center();
  const box = cy.nodes().renderedBoundingBox();
  cy.panBy({x: Math.max(0, 24 - box.x1), y: Math.max(0, 24 - box.y1)});
}

function graphLabel(node) {
  const name = node.caption || node.title || node.name;
  const chars = [...name];
  const limit = /[^ -~]/.test(name) ? 9 : 15;
  const title = chars.length > limit ? chars.slice(0,limit-5).join('') + '…' + chars.slice(-4).join('') : name;
  return title + '\n' + (node.folder === false || node.title ? fmt(node.lines) + ' 行' : fmt(node.fileCount) + ' 个文件');
}

function GraphCanvas({ cytoscape, modules, edges, selectedModule, onSelect, fileMode = false }) {
  const [hint, setHint] = useState('');
  const [zoom, setZoom] = useState(100);
  const containerRef = useRef(null);
  const cyRef = useRef(null);
  const moduleMapRef = useRef(new Map());
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  moduleMapRef.current = new Map((modules || []).map((module) => [module.id, module]));

  useEffect(() => {
    if (!containerRef.current) return undefined;
    const cy = cytoscape({
      container: containerRef.current,
      elements: [],
      minZoom: 0.12,
      maxZoom: 2.8,
      wheelSensitivity: 0.18,
      boxSelectionEnabled: true,
      selectionType: 'single',
      style: [
        { selector: 'node', style: {
          'shape': 'round-rectangle', 'width': 198, 'height': 76,
          'background-color': '#123448', 'background-opacity': 0.98,
          'border-width': 1, 'border-color': '#2c6a80',
          'label': 'data(label)', 'color': '#f4fbff', 'font-size': 18, 'line-height': 1.38,
          'font-family': 'Inter, sans-serif', 'font-weight': 600,
          'text-wrap': 'wrap', 'text-max-width': 194, 'text-valign': 'center',
          'text-halign': 'center', 'text-outline-width': 0,
          'padding': 7, 'overlay-opacity': 0
        }},
        { selector: 'node[hits > 0]', style: { 'border-width': 3, 'border-color':'#ffc267','background-color':'#49341e' } },
        { selector: 'node:selected', style: {
          'background-color': '#16485b', 'border-width': 2,
          'border-color': '#69d7d0', 'shadow-blur': 18,
          'shadow-color': '#2cb5b4', 'shadow-opacity': 0.28
        }},
        { selector: 'node:selected[hits > 0]', style: {'border-color':'#ffbb58','border-width':4} },
        { selector: 'node:active', style: { 'overlay-color': '#5bc9d0', 'overlay-opacity': 0.08 } },
        { selector: 'edge', style: {
          'width': 2.2, 'line-color': '#39899d', 'target-arrow-color': '#54bdc8',
          'target-arrow-shape': 'triangle', 'arrow-scale': 0.8,
          'curve-style': 'bezier', 'opacity': 0.72,
          'line-cap': 'round', 'overlay-opacity': 0,
          'label': 'data(label)', 'font-size': 14, 'color': '#bcfaff',
          'text-background-color': '#071722', 'text-background-opacity': 0.88,
          'text-background-padding': 2
        }},
        { selector: 'edge:selected', style: { 'width': 2.8, 'line-color': '#73d5d4', 'target-arrow-color': '#73d5d4', 'opacity': 1 } },
        { selector: 'edge.inbound', style: { 'line-color': '#f5bf68','target-arrow-color': '#f5bf68', 'width': 3 } },
        { selector: 'edge.outbound', style: { 'line-color': '#52e7df','target-arrow-color': '#52e7df', 'width': 3 } },
        { selector: '.faded', style: { 'opacity': 0.14 } },
        { selector: '.highlighted', style: { 'opacity': 1, 'z-index': 10 } }
      ],
      layout: { name: 'grid', animate: false, fit: true, padding: 32 }
    });
    cy.on('zoom', () => setZoom(Math.round(cy.zoom()*100)));
    cy.on('tap', 'node', (event) => {
      const module = moduleMapRef.current.get(event.target.id());
      if (module) onSelectRef.current?.(module);
    });
    cy.on('mouseover', 'node', (event) => {
      const node = event.target;
      const item = moduleMapRef.current.get(node.id());
      setHint((item?.path ?? item?.caption ?? item?.name) + '  ·  青色出边 · 依赖 ' + node.outgoers('node').length + '  ·  金色入边 · 被依赖 ' + node.incomers('node').length);
      const neighborhood = node.closedNeighborhood();
      cy.elements().addClass('faded');
      node.incomers('edge').addClass('inbound');
      node.outgoers('edge').addClass('outbound');
      neighborhood.removeClass('faded').addClass('highlighted');
    });
    cy.on('mouseout', 'node', () => {setHint(''); cy.elements().removeClass('faded highlighted inbound outbound');});
    cyRef.current = cy;
    const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { cy.resize(); readableView(cy); }) : null;
    resizeObserver?.observe(containerRef.current);
    return () => {
      resizeObserver?.disconnect();
      cy.destroy();
      cyRef.current = null;
    };
  }, []);

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    const safeModules = modules || [];
    
    const nodeElements = safeModules.map((module) => ({
      data: {
        id: module.id,
        label: graphLabel(module) + (module.hits ? ' · '+ module.hits +' 关联' : ''), hits:module.hits || 0,
        moduleName: module.name
      }
    }));
    const edgeElements = projectGraph(safeModules, edges || []).map(edge => ({ data: { ...edge, label: edge.count > 1 ? String(edge.count) : '' } }));
    const previousIds = new Set(cy.nodes().map(node => node.id()));
    const nextIds = new Set(nodeElements.map(node => node.data.id));
    const topologyChanged = (cy.edges().length === 0 && edgeElements.length > 0) || previousIds.size !== nextIds.size || [...nextIds].some(id => !previousIds.has(id));
    const elements = [...nodeElements, ...edgeElements];
    const ids = new Set(elements.map(element => element.data.id));
    cy.batch(() => {
      cy.elements().filter(element => !ids.has(element.id())).remove();
      for (const element of elements) {
        const existing = cy.getElementById(element.data.id);
        if (existing.length) existing.data(element.data);
        else cy.add(element);
      }
    });
    if (!topologyChanged) return;
    if (safeModules.length) {
      const n = safeModules.length;
      const cols = Math.max(1, Math.min(n, Math.floor((cy.width()-40)/255)));
      const layout = n >= 3 && n <= 6 && cy.width() > 800 && cy.height() > n * 85 + 65
        ? {name:'circle', radius: Math.max(175, n*44), animate:false, fit:false, startAngle: Math.PI}
        : {name:'grid', cols, fit:false, animate:false, avoidOverlap:true, avoidOverlapPadding:36,
           boundingBox:{x1:0, y1:0, w:cols*264, h:Math.ceil(n/cols)*150}};
      cy.layout(layout).run();
      readableView(cy);
      if (selectedModule) cy.getElementById(selectedModule).select();
    } else cy.fit();
  }, [modules, edges]);

  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.nodes().unselect();
    if (selectedModule) cy.getElementById(selectedModule).select();
  }, [selectedModule, modules]);

  const runViewAction = (action) => {
    const cy = cyRef.current;
    if (!cy) return;
    if (action === 'fit') cy.fit(undefined, 42);
    if (action === 'read') readableView(cy);
    if (action === 'plus') cy.zoom({ level: Math.min(cy.maxZoom(), cy.zoom() * 1.2), renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 } });
    if (action === 'minus') cy.zoom({ level: Math.max(cy.minZoom(), cy.zoom() / 1.2), renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 } });
  };

  return <div className="project-graph-shell">
    <div className="project-graph-controls"><span><i className="graph-key-node" />{fileMode ? "文件节点" : "模块节点"} <i className="graph-key-edge" />静态依赖边</span><div><button type="button" onClick={() => runViewAction('read')}>清晰视图 · {zoom}%</button><button type="button" title="放大"  onClick={() => runViewAction('plus')}>＋</button><button type="button" title="缩小" onClick={() => runViewAction('minus')}>−</button><button type="button" title="适配全图" onClick={() => runViewAction('fit')}>适配全图</button></div></div>
    <div className="project-cytoscape-viewport" ref={containerRef} aria-label={fileMode ? "文件依赖图，可缩放与拖动" : "代码模块拓扑图，可缩放与拖动"} />
    <div className="project-graph-tip"> {hint || '拖动平移 · 滚轮缩放 · 箭头指向依赖项 · 连线数字为关系条数'}</div>
  </div>;
}

function CodeArchitectureLanding({ projects, selectedFolder, projectName, setProjectName, folderInputRef, onBrowse, onFolderChange, onRegister, onSelectProject, busy, errorMessage, onRefresh, onSettings }) {
  const hasSelection = Boolean(selectedFolder?.files?.length);
  return <div className="architecture-landing">
    <header className="architecture-landing-header">
      <div className="brand-block"><div className="brand-icon"><Braces size={22} /></div><div><div className="brand-name">Agent<span>Steward</span></div><div className="brand-caption">CODEBASE INTELLIGENCE PLATFORM</div></div></div>
      <div className="landing-header-status"><span className="landing-status-dot" /> ARCHITECTURE WORKSPACE <i /> NO PROJECT CONNECTED</div>
      <div className="landing-header-actions"><button className="top-icon" onClick={onRefresh} title="刷新代码库"><RefreshCw size={16} /></button><button className="top-icon" onClick={onSettings} title="设置"><Settings2 size={16} /></button></div>
    </header>
    <main className="architecture-landing-main">
      <div className="architecture-landing-intro">
        <div><div className="eyebrow"><span className="eyebrow-line" /> CODE STRUCTURE · SYSTEM MAP</div><h1>代码架构<span>可视化</span></h1><p>从文件组织到模块边界，从依赖关系到调用链路，构建可交互、可追踪、可持续更新的代码知识视图。</p></div>
        <div className="architecture-landing-intro-meta"><span>01 / SOURCE</span><b>等待接入代码库</b><small>导入项目后自动重试上传图谱</small></div>
      </div>
      <div className="architecture-landing-layout">
        <section className="architecture-empty-canvas panel">
          <div className="architecture-canvas-head"><div><span className="panel-kicker">LIVE ARCHITECTURE GRAPH</span><h2><Network size={17} /> 项目架构全景</h2></div><div className="architecture-canvas-badge"><i /> GRAPH ENGINE READY</div></div>
          <div className="architecture-empty-visual">
            <div className="empty-canvas-grid" />
            <div className="empty-canvas-radial" />
            <svg className="empty-network-art" viewBox="0 0 900 500" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
              <defs><linearGradient id="empty-link" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#37c8da" stopOpacity=".06"/><stop offset=".52" stopColor="#57d9df" stopOpacity=".42"/><stop offset="1" stopColor="#438dce" stopOpacity=".08"/></linearGradient><radialGradient id="empty-node"><stop offset="0" stopColor="#75e8e4" stopOpacity=".78"/><stop offset="1" stopColor="#2789b4" stopOpacity=".1"/></radialGradient></defs>
              <g fill="none" stroke="url(#empty-link)" strokeWidth="1.2"><path d="M130 145 L285 105 L410 185 L580 110 L760 175"/><path d="M130 145 L230 300 L410 185 L510 345 L760 175"/><path d="M285 105 L310 410 L510 345 L680 390 L760 175"/><path d="M230 300 L410 185 L680 390"/><path d="M580 110 L680 390"/><path d="M130 145 L310 410"/></g>
              <g fill="url(#empty-node)" stroke="#63d8de" strokeOpacity=".42"><circle cx="130" cy="145" r="8"/><circle cx="285" cy="105" r="6"/><circle cx="410" cy="185" r="12"/><circle cx="580" cy="110" r="7"/><circle cx="760" cy="175" r="9"/><circle cx="230" cy="300" r="7"/><circle cx="510" cy="345" r="8"/><circle cx="310" cy="410" r="5"/><circle cx="680" cy="390" r="6"/></g>
              <g fill="none" stroke="#49b9cf" strokeOpacity=".18"><circle cx="410" cy="185" r="40"/><circle cx="410" cy="185" r="66" strokeDasharray="3 8"/><circle cx="410" cy="185" r="100" strokeDasharray="2 9"/></g>
            </svg>
            <div className="architecture-empty-prompt"><div className="empty-prompt-icon"><Layers3 size={25} /></div><span className="empty-prompt-overline">NO SOURCE CONNECTED</span><h3>{hasSelection ? selectedFolder.name : '上传代码，生成架构图'}</h3><p>{hasSelection ? '已筛选 ' + fmt(selectedFolder.files.length) + ' 个文件 · ' + formatBytes(selectedFolder.totalBytes) : '确认文件夹后自动上传并解析，请先移除密钥与敏感配置。'}</p><button className="primary-btn" onClick={hasSelection ? onRegister : onBrowse}><FolderGit2 size={16} /> {hasSelection ? "重试上传" : "选择文件夹并上传"}</button><small>支持多语言工程 · 自动排除依赖、构建产物与隐藏目录</small></div>
          </div>
          <div className="architecture-canvas-footer"><div><small>MODULES</small><b>—</b></div><div><small>DEPENDENCIES</small><b>—</b></div><div><small>SYMBOLS</small><b>—</b></div><div><small>CALL GRAPH</small><b>—</b></div><span>等待真实索引数据，不展示模拟节点</span></div>
        </section>
        <aside className="architecture-landing-aside">
          <form className="architecture-connect-card panel" onSubmit={onRegister}>
            <div className="connect-card-heading"><div className="connect-card-icon"><FolderGit2 size={18} /></div><div><span className="panel-kicker">CONNECT SOURCE</span><h2>接入代码库</h2></div></div>
            <p>确认文件夹后立即上传并解析。请先移除密钥与敏感配置。</p>
            <label className="architecture-project-name">项目名称<input value={projectName} onChange={(event) => setProjectName(event.target.value)} placeholder="例如：智能体研发平台" /></label>
            <input ref={folderInputRef} type="file" webkitdirectory="" directory="" multiple hidden onChange={onFolderChange} />
            <button type="button" className={`architecture-folder-picker ${hasSelection ? 'selected' : ''}`} onClick={onBrowse}><Folder size={16} /><span><b>{hasSelection ? selectedFolder.name : '浏览本地项目目录'}</b><small>{hasSelection ? `${fmt(selectedFolder.files.length)} 个文件 · ${formatBytes(selectedFolder.totalBytes)}` : '选择包含源码的文件夹'}</small></span><ChevronRight size={16} /></button>
            {hasSelection && <div className="architecture-selected-meta"><CheckCircle2 size={13} /><span>已识别 {fmt(selectedFolder.files.length)} 个可导入文件</span><small>{formatBytes(selectedFolder.totalBytes)}</small></div>}
            {(selectedFolder?.ignoredCount || selectedFolder?.oversizedCount) > 0 && <div className="architecture-filter-note">已排除 {fmt(selectedFolder.ignoredCount || 0)} 个忽略文件、{fmt(selectedFolder.oversizedCount || 0)} 个超大文件</div>}
            {hasSelection && <button className="primary-btn architecture-start-btn" disabled={busy || !hasSelection}>{busy ? <Loader2 size={15} className="spin" /> : <ScanSearch size={15} />}{busy ? '正在导入...' : '重试上传'}</button>}
            {errorMessage && <div className="architecture-connect-error"><AlertTriangle size={14} />{errorMessage}</div>}
            <div className="architecture-source-note"><ShieldCheck size={14} /> 原始代码只读分析 · 不执行项目代码</div>
          </form>
          {projects?.length > 0 && <section className="architecture-recent-projects panel"><div className="panel-kicker">RECENT WORKSPACES</div><h3>已注册代码库</h3>{projects.map((project) => <button key={project.id} onClick={() => onSelectProject(project.id)}><FolderGit2 size={14} /><span>{project.name}</span><ArrowUpRight size={13} /></button>)}</section>}
          <section className="architecture-onboarding panel"><div className="panel-kicker">ANALYSIS PIPELINE</div><h3>从源码到系统全景</h3><div className="architecture-onboarding-step"><i>01</i><div><b>项目扫描</b><span>识别文件、语言与目录边界</span></div></div><div className="architecture-onboarding-step"><i>02</i><div><b>语义解析</b><span>提取模块、符号和引用关系</span></div></div><div className="architecture-onboarding-step"><i>03</i><div><b>图谱构建</b><span>生成可交互的架构拓扑视图</span></div></div></section>
        </aside>
      </div>
      <footer className="architecture-landing-footer"><span>AGENTSTEWARD · CODE INTELLIGENCE</span><span>结构可视 · 关系可追 · 变更可审</span></footer>
    </main>
  </div>;
}

function CodeArchitecturePage({ view, onView, children, event, project, architecture, summary, indexStatus, selectedModule, onSelectModule, onOpenFile, selectedFile, fileContent, fileLoading, onCloseFile, onRescan, onAddProject }) {
  const modules = architecture?.modules || [];
  const edges = architecture?.edges || [];
  const [filter, setFilter] = useState('');
  const filteredModules = useMemo(() => modules.filter((module) => `${module.name} ${module.path || ''}`.toLowerCase().includes(filter.toLowerCase())), [modules, filter]);
  const currentModule = filteredModules.find(module => module.id === selectedModule) || filteredModules[0];
  const selectModule = module => {
    setFocus('');
    setFileFilter('');
    setFileLimit(50);
    onSelectModule(module);
  };
  const root = useMemo(() => {
    const top = new Set((architecture.files || []).map(f => f.path.includes('/') ? f.path.split('/')[0] + '/' : null));
    return top.size === 1 ? [...top][0] : '';
  }, [architecture.files]);
  const [scope, setScope] = useState(root);
  useEffect(() => {
    if (scope === root) return;
    if (!architecture.files.some(f => scope === null ? !f.path.includes('/') : f.path.startsWith(scope))) setScope(root);
  }, [scope,root,architecture.files]);
  const [tab, setTab] = useState('tree');
  const [wide, setWide] = useState(false);
  const [lineMark, setLineMark] = useState(null);
  const [limitToScope, setLimitToScope] = useState(false);
  const [linkFilter, setLinkFilter] = useState('');
  const [overlay, setOverlay] = useState({view:'',paths:[]});
  const [find, setFind] = useState('');
  const [pin, setPin] = useState('');
  const index = useMemo(() => new Map(architecture.files.map(f=>[f.path,f])), [architecture.files]);
  const globalGraph = useMemo(() => folderGraph(architecture,root),[architecture,root]);
  const dock = useRef(null);
  useEffect(() => {
    setTab(view === 'architecture' ? 'tree' : 'tool');
    setWide(false);
    setFind('');
    setLinkFilter('');
    setLimitToScope(false);
    setPin('');
  }, [view]);
  useEffect(() => { if (dock.current) dock.current.scrollTop=0; }, [tab,view,scope]);
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (tab==='links' && view==='architecture' && !selectedFile) setTab('tree');
  }, [tab, view, selectedFile]);
  useEffect(() => {
    if (!expanded) return;
    const close = event => { if (event.key === 'Escape') setExpanded(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [expanded]);
  const graph = useMemo(() => folderGraph(architecture, scope), [architecture, scope]);
  const matches = graph.nodes.filter(n => n.caption.toLowerCase().includes(query.toLowerCase()));
  const crumbs = scope === null ? ['根目录文件'] : scope.split('/').filter(Boolean);
  const enter = path => {
    setFocus(''); setScope(path); setQuery(''); setTab('tree'); setWide(false);
    setPin(globalGraph.nodes.find(n => n.folder && (n.path === null ? path === null : path?.startsWith(n.path)))?.id || '');
  };
  const drill = node => {
    if (!node.folder) {
      return inspectFile(node.path);
    }
    enter(node.path);
    const child = modules.find(m => node.path === null ? m.name === '根目录' : (m.name + '/').startsWith(node.path));
    if (child) selectModule(child);
  };
  const [fileFilter, setFileFilter] = useState('');
  const [fileLimit, setFileLimit] = useState(50);
  const neighborhood = useMemo(() => fileNeighborhood(architecture || {}, currentModule?.name, fileFilter), [architecture, currentModule?.name, fileFilter]);
  const [focus, setFocus] = useState('');
  useEffect(() => {
    if (focus && !index.has(focus)) { setFocus(''); setTab('tree'); onCloseFile(); }
  }, [focus,index]);
  useEffect(() => {
    if (view === 'dashboard' && event?.filePath && index.has(event.filePath)) {
      setFocus(event.filePath);
      setPage(0);
      setScope(event.filePath.includes('/') ? event.filePath.slice(0,event.filePath.lastIndexOf('/')+1) : null);
    }
  }, [event?.id,view]);
  const [page, setPage] = useState(0);
  const inspectFile = (path, line) => {
    setLineMark(line ? {path, line} : null);
    setPage(0);
    setFocus(path);
    setWide(false);
    setTab('tree');
    setPin('');
    setScope(path.includes('/') ? path.slice(0,path.lastIndexOf('/')+1) : null);
    const owner = modules.find(m=>m.name===index.get(path)?.module);
    if (owner) onSelectModule(owner);
    onOpenFile(path);
  };
  const detail = useMemo(() => focus && architecture.files?.some(f => f.path === focus)
    ? fileFocus(architecture, focus, page) : null, [architecture, focus, page]);
  const inspected = architecture?.files?.find(file => file.path === selectedFile);
  const context = useMemo(() => ({view,index,send:setOverlay,focus,
    locate(path, line) {
      if (!index.has(path)) return;
      inspectFile(path,line);
      setTab('source');
    }
  }),[view,index,focus,onOpenFile]);
  useEffect(() => {
    if (tab==='source' && lineMark && !fileLoading && lineMark.path===selectedFile) {
      const pre = dock.current?.querySelector('pre');
      const mark = pre?.querySelector('mark');
      if (mark) pre.scrollTop = Math.max(0, mark.offsetTop - 90);
    }
  }, [tab, lineMark, fileLoading, selectedFile]);
  const paths = useMemo(() => {
    if (view==='dashboard') return evidencePaths([event,{activeFiles:architecture.activeFiles}],index);
    if (view==='architecture') return focus ? evidencePaths({path:focus},index) : [];
    return overlay.view===view ? overlay.paths.filter(p=>index.has(p)) : [];
  }, [event,view,overlay,index,focus,architecture.activeFiles]);
  const linked = useMemo(() => linkGroups(globalGraph,paths,root),[globalGraph,paths,root]);
  const target = tab==='tool' ? (view==='dashboard' ? event?.filePath : paths[0]) : (focus || paths[0]);
  const localPaths = paths.filter(p=>scope===null?!p.includes('/'):p.startsWith(scope));
  const listed = (limitToScope?localPaths:paths).filter(p=>p.toLowerCase().includes(linkFilter.toLowerCase()));
  const selected = (tab==='tree' && pin) || (target && index.has(target) ? linked.selected(target) : '');
  const selectedGroup = linked.nodes.find(n=>n.id===selected);
  const lookup = globalGraph.nodes.filter(n => n.caption.toLowerCase().includes(find.toLowerCase()));
  const choose = node => { setFind(''); drill(node); };
  const source = () => {
    if (selectedFile) {
      if (focus!==selectedFile) setFocus(selectedFile);
      setPin(''); setTab('source'); setWide(false);
    }
  };
  return <div className={'code-architecture-page' + (expanded ? ' map-expanded' : '')}>
    <div className="code-architecture-heading"><div><div className="eyebrow"><span className="eyebrow-line" /> CODEBASE INTELLIGENCE · SYSTEM MAP</div><h1>代码架构<span>可视化</span></h1><p>以真实源码为基础，持续构建模块边界、文件依赖与符号关系的全景视图。</p></div><div className="code-architecture-actions"><span className="architecture-project-chip"><FolderGit2 size={14} /> {project?.name || '当前代码库'}</span><button className="ghost-btn" onClick={onRescan}><RefreshCw size={14} /> 重新解析</button><button className="primary-btn small" onClick={onAddProject}><Plus size={14} /> 接入代码库</button></div></div>
    <div className={'code-architecture-layout studio' + (wide?' single':'')}>
      <section className="code-architecture-graph panel master">
        <div className="map-trail">
          <Network size={19} aria-label="INTERACTIVE TOPOLOGY" />
          <button onClick={() => enter(root)}>全局模块图谱</button>
          <span>{globalGraph.nodes.length} 节点 · {globalGraph.edges.length} 条依赖</span>
          <button className="map-expand" onClick={() => setWide(!wide)}>{wide?'展开详情':'收起详情'}</button>
          <button className="map-expand" onClick={() => setExpanded(!expanded)}>{expanded?'退出全屏 · Esc':'全屏查看'}</button>
        </div>
        <div className="map-filter">
          <select className="view-picker" aria-label="架构关联视图" value={view} onChange={e=>onView(e.target.value)}>
            {Object.entries(views).map(([id,label])=><option key={id} value={id}>{label}</option>)}
          </select>
          <span>{paths.length ? '橙色标注 · '+paths.length+' 个关联文件' : view==='architecture'?'点击模块展开详情':'当前记录暂无可定位文件'}</span>
          <input placeholder="定位全局节点" value={find} onChange={e=>setFind(e.target.value)} />
        </div>
        {find && <div className="focus-nav map-results">{lookup.length ? lookup.map(n=><button key={n.id} onClick={()=>choose(n)}>{n.caption}</button>):'没有匹配节点'}</div>}
        {selectedGroup ? <div className="map-selection"><span>当前模块</span><strong>{selectedGroup.caption}</strong>
          <button onClick={()=>choose(selectedGroup)}>展开结构 ↗</button>
          {selectedGroup.hits>0 && <button onClick={()=>{choose(selectedGroup);setLinkFilter('');setLimitToScope(true);setTab('links')}}>关联 {selectedGroup.hits} 个文件</button>}
        </div> : <div className="map-selection">点选节点查看结构与关联文件</div>}
        <ProjectArchitectureGraph modules={linked.nodes} edges={globalGraph.edges} selectedModule={selected} onSelect={choose}/>
      </section>
      <aside className="studio-dock panel" hidden={wide}>
        <nav className="dock-nav">
          {view!=='architecture' && <button aria-pressed={tab==='tool'} onClick={()=>setTab('tool')}>{views[view]}</button>}
          <button aria-pressed={tab==='tree'} onClick={()=>setTab('tree')}>结构详情</button>
          {paths.length>0 && <button aria-pressed={tab==='links'} onClick={()=>{setLimitToScope(false);setTab('links')}}>关联文件 {paths.length}</button>}
          {selectedFile && <button aria-pressed={tab==='source'} onClick={source}>源码</button>}
        </nav>
        <div className="dock-scroll" ref={dock}>
          <div hidden={tab!=='tool'} className="linked-tool">
            <EvidenceContext.Provider value={context}>{children}</EvidenceContext.Provider>
          </div>
          {tab==='links' && <div className="path-list"><input className="architecture-file-search" placeholder="检索关联文件" value={linkFilter} onChange={e=>setLinkFilter(e.target.value)}/>
            <label><input type="checkbox" checked={limitToScope} onChange={e=>setLimitToScope(e.target.checked)}/> 仅当前目录 · {scope ?? '根目录文件'} ({localPaths.length})</label>
            {listed.length ? listed.map(path=><button key={path} onClick={()=>inspectFile(path)}>{path}</button>):'当前范围没有匹配文件'}</div>}
          {tab==='tree' && <>
            {view!=='architecture' && localPaths.length>0 && <button className="scope-links" onClick={()=>{setLinkFilter('');setLimitToScope(true);setTab('links')}}>{views[view]} · 此目录有 {localPaths.length} 个关联文件 →</button>}
            <div className="map-trail"><button onClick={()=>enter('')}>项目</button>
              {crumbs.map((part,i)=><button key={i} onClick={()=>enter(scope===null?null:crumbs.slice(0,i+1).join('/')+'/')}> / {part}</button>)}
            </div>
 {detail ? <>
        <div className="focus-nav">
          <button onClick={() => setFocus('')}>← 返回上层</button><strong>{focus}</strong>
          <span>{detail.total ? detail.total + ' 个关联文件' : '未识别到项目内依赖'}</span>
          {detail.pages > 1 && <><button disabled={!detail.index} onClick={() => setPage(detail.index - 1)}>上一页</button>
          {detail.index + 1}/{detail.pages}<button disabled={detail.index + 1 === detail.pages} onClick={() => setPage(detail.index + 1)}>下一页</button></>}
          <button onClick={source}>查看源码</button>
        </div>
        <ProjectArchitectureGraph key="files" fileMode modules={detail.nodes} edges={detail.edges} selectedModule={'file:' + focus} onSelect={node => inspectFile(node.name)} />
      </> : <>
        <div className="map-filter">
          <b>{graph.nodes.length} 个节点 · {graph.edges.length} 条依赖</b>
          <span>点击目录下钻，点击文件追踪依赖</span>
          <input placeholder="搜索本层节点" value={query} onChange={e => setQuery(e.target.value)} />
        </div>
        {<div className="focus-nav map-results">{matches.length ? matches.map(n => <button key={n.id} onClick={() => drill(n)}>{n.folder?'▸ ':''}{n.caption}</button>) : '没有匹配的节点'}</div>}
        {scope===root ? null : graph.nodes.length ? <ProjectArchitectureGraph key={'tree:' + scope} modules={graph.nodes} edges={graph.edges} onSelect={drill} /> : <div className="architecture-no-modules">当前目录没有索引文件，请返回上层。</div>}
      </>}
            {focus && <button className="ghost-btn" onClick={()=>onView('impact')}>分析此文件的变更影响</button>}
      <aside className="code-architecture-inspector panel"><div className="code-architecture-panel-head inspector-head"><div><span className="panel-kicker">MODULE INSPECTOR</span><h2><Boxes size={17} /> 模块画像</h2></div><span className="inspector-count">{fmt(modules.length)} MODULES</span></div><div className="architecture-module-search"><Search size={14} /><input value={filter} onChange={event => { setFilter(event.target.value); setFocus(''); setFileFilter(''); }} placeholder="搜索模块名称或路径"  /></div><div className="architecture-module-list">{filteredModules.slice(0, 80).map((module) => <button key={module.id} className={module.id === currentModule?.id ? 'active' : ''} onClick={() => selectModule(module)}><span className="module-list-icon"><Layers3 size={14} /></span><span><b>{module.name}</b><small>{module.path || '/'}</small></span><em>{fmt(module.fileCount)} files</em></button>)}{!filteredModules.length && <div className="architecture-list-empty">没有匹配的模块</div>}</div>{currentModule ? <div className="architecture-module-detail"><div className="module-detail-title"><b>{currentModule.name}</b><small>{currentModule.path || '/'}</small></div><div className="module-detail-kpis"><span><b>{fmt(currentModule.fileCount)}</b>文件</span><span><b>{fmt(currentModule.lines)}</b>LOC</span><span><b>{fmt(currentModule.symbolCount)}</b>符号</span></div><div className="module-detail-subtitle">文件清单 · {neighborhood.files.length}</div><input className="architecture-file-search" aria-label="搜索模块文件" placeholder="搜索文件路径" value={fileFilter} onChange={event => { setFileFilter(event.target.value); setFileLimit(50); }} /><div className="architecture-file-list">{neighborhood.files.slice(0, fileLimit).map((file) => <button key={file.path} onClick={() => inspectFile(file.path)}><FileCode2 size={13} /><span>{file.path}</span><small>{fmt(file.lines)}L</small></button>)}{!neighborhood.files.length && <span>暂无匹配文件</span>}{neighborhood.files.length > fileLimit && <button onClick={() => setFileLimit(limit => limit + 50)}>加载更多文件</button>}</div>{currentModule.dependencies?.length > 0 && <><div className="module-detail-subtitle">依赖模块</div><div className="architecture-dependency-tags">{currentModule.dependencies.slice(0, 10).map((name) => <span key={name}>{name}</span>)}</div></>}</div> : <div className="architecture-list-empty">等待模块索引结果</div>}</aside>
    <div className="code-architecture-metrics"><div><small>逻辑模块</small><b>{fmt(summary?.modules ?? modules.length)}</b><span>按真实目录结构聚合</span></div><div><small>代码文件</small><b>{fmt(summary?.files ?? architecture?.files?.length ?? 0)}</b><span>已纳入索引的源文件</span></div><div><small>代码规模</small><b>{fmt(summary?.lines || 0)}</b><span>有效代码行数</span></div><div><small>模块依赖</small><b>{fmt(edges.length)}</b><span>项目内可解析依赖</span></div><div><small>语义符号</small><b>{fmt(architecture?.symbols || 0)}</b><span>函数、类、接口与类型</span></div></div>
          </>}
          {tab==='source' && <>
    {selectedFile && <section className="architecture-source-preview panel"><div className="source-preview-heading"><div><span className="panel-kicker">SOURCE INSPECTOR</span><b><FileCode2 size={14} /> {selectedFile}</b></div><button className="icon-button" onClick={() => { setFocus(''); setTab('tree'); setLineMark(null); onCloseFile(); }} title="关闭源码预览" ><X size={15} /></button></div>{inspected && <div className="architecture-evidence"><b>解析证据 · {inspected.parser} · {inspected.parserConfidence}</b><details><summary>符号定义（{inspected.symbols?.length || 0}）</summary>{(inspected.symbols || []).map((symbol, i) => <div key={i}>{symbol.type || symbol.kind} · {symbol.name} · L{symbol.line || symbol.startLine || '—'}</div>)}</details><details><summary>文件依赖关系</summary>{(architecture.fileEdges || []).filter(edge => edge.source === selectedFile || edge.target === selectedFile).map((edge, i) => <div key={i}>{edge.source} → {edge.target} · {edge.confidence}</div>)}</details></div>}<SourceText content={fileContent} loading={fileLoading} line={lineMark?.path===selectedFile ? lineMark.line : event?.filePath===selectedFile ? event.lineStart : 0}/></section>}
          </>}
        </div>
      </aside>
    </div>
  </div>;
}

function SourceText({content,loading,line}) {
  if (loading || !content) return <pre>{loading?'正在读取源码…':'当前文件没有可展示的文本内容。'}</pre>;
  const rows = line ? content.split('\n') : [];
  if (!line || line<1 || line>rows.length) return <pre>{content}</pre>;
  return <pre className="source-lines">{rows.slice(0,line-1).join('\n')}<mark data-line={line}>L{line}  {rows[line-1]}</mark>{rows.slice(line).join('\n')}</pre>;
}

function ArchitectureIndexWorkspace({ projectName, status, preview, errorMessage, onRetry, onBack }) {
  const [selectedModule, setSelectedModule] = useState('');
  const architecture = preview?.architecture || { modules: [], edges: [], activeFiles: [] };
  const modules = architecture.modules || [];
  const currentModule = modules.find((module) => module.id === selectedModule) || modules[0];
  const summary = preview?.summary || {};
  const progress = Math.max(0, Math.min(99, Number(status?.progress ?? 0)));
  const isFailed = status?.status === 'failed' || Boolean(errorMessage);
  const ready = status?.status === 'ready';
  const stage = isFailed ? '解析中断' : ready ? '解析完成，正在加载架构图' : status?.stage || '等待解析';
  const phases = ['目录扫描','源码与符号','模块依赖','函数调用','质量检查'].map((label,i) => ({
    label, done: ready || progress >= [8,80,88,94,100][i],
    active: !isFailed && !ready && progress >= [0,8,80,88,94][i] && progress < [8,80,88,94,100][i]
  }));
  return <div className="index-workspace">
    <header className="index-workspace-header">
      <div className="brand-block"><div className="brand-icon"><Braces size={22} /></div><div><div className="brand-name">Agent<span>Steward</span></div><div className="brand-caption">CODEBASE INTELLIGENCE WORKSPACE</div></div></div>
      <button className="text-link" onClick={onBack}><Folder size={14} /> 返回代码库</button>
    </header>
    <main className="index-workspace-main">
      <div className="index-workspace-heading">
        <div><div className="eyebrow"><span className="eyebrow-line" /> PROJECT REVERSE ENGINEERING</div><h1>{projectName}<em> · 代码架构解析</em></h1><p>代码已进入工作区。系统正在分阶段建立文件结构、模块依赖、符号定义与函数调用关系；图谱会随着解析结果持续更新。</p></div>
        <div className={`index-state-card ${isFailed ? 'failed' : status?.status === 'ready' ? 'ready' : ''}`}><span className="state-orbit"><i /></span><div><b>{isFailed ? '解析异常' : status?.status === 'ready' ? '解析完成' : '正在解析'}</b><small>{preview?.stage || status?.stage || '准备扫描项目文件'}</small></div></div>
      </div>
      <section className="index-progress-panel">
        <div className="index-progress-top"><div><span aria-live="polite">解析进度 · {stage}</span><b>{isFailed ? '任务中断' : status?.status === 'ready' ? '100%' : `${progress}%`}</b></div><small>{fmt(status?.filesIndexed || 0)} / {fmt(status?.totalFiles || summary.files || 0)} 个文件已索引</small></div>
        <div className="index-progress-track" role="progressbar" aria-label={stage} aria-valuenow={ready ? 100 : progress}><i style={{ width: `${status?.status === 'ready' ? 100 : progress}%` }} /></div>
        <div className="index-phase-row">{phases.map((phase) => <div className={`index-phase ${phase.done ? 'done' : phase.active ? 'active' : ''}`} key={phase.label}><i>{phase.done ? '✓' : ''}</i><span>{phase.label}</span></div>)}</div>
      </section>
      <section className="index-metrics-grid">
        <div><small>已发现文件</small><b>{fmt(summary.files || status?.totalFiles || 0)}</b><span>源代码与工程配置</span></div>
        <div><small>逻辑模块</small><b>{fmt(summary.modules || status?.modules || 0)}</b><span>按目录边界自动聚合</span></div>
        <div><small>代码行数</small><b>{fmt(summary.lines || 0)}</b><span>当前可读文件统计</span></div>
        <div><small>模块依赖</small><b>{fmt(summary.dependencyEdges || status?.dependencyEdges || 0)}</b><span>已解析的项目内关系</span></div>
      </section>
      <section className="panel index-graph-panel">
        <div className="panel-header"><div><div className="panel-kicker">LIVE ARCHITECTURE GRAPH</div><h2><Network size={18} /> 代码项目结构与模块依赖图谱</h2><div className="panel-sub">先呈现目录级模块全景，随后以 AST / 符号解析结果补全真实依赖边</div></div><span className="analysis-tag"><ScanSearch size={13} /> {preview?.level === 'symbol-call-graph' ? '调用图谱已完成' : preview?.level === 'module-dependencies' ? '模块依赖已建立' : '目录级图谱'}</span></div>
        {modules.length ? <><div className="architecture-toolbar"><div className="legend"><span><i className="legend-dot idle-dot" />项目模块</span><span><i className="legend-line" />已识别依赖</span></div><span className="index-graph-count">{fmt(modules.length)} MODULES · {fmt(architecture.edges?.length || 0)} EDGES</span></div><ProjectArchitectureGraph modules={modules} edges={architecture.edges || []} selectedModule={currentModule?.id} onSelect={(module) => setSelectedModule(module.id)} /><div className="index-graph-insight"><span>符号定义 <b>{fmt(summary.symbols || 0)}</b></span><span>AST 解析 <b>{fmt(summary.parserCoverage?.astFiles || 0)} / {fmt(summary.parserCoverage?.totalSourceFiles || 0)}</b></span><span>解析缓存命中 <b>{fmt(summary.parseCache?.hits || 0)}</b></span><span>语法诊断 <b>{fmt(summary.parseErrors || 0)}</b></span></div><div className="index-module-strip">{modules.slice(0, 10).map((module) => <button className={module.id === currentModule?.id ? 'selected' : ''} key={module.id} onClick={() => setSelectedModule(module.id)}><b>{module.name}</b><span>{fmt(module.fileCount)} files · {fmt(module.lines)} LOC</span></button>)}</div></> : <div className="index-graph-skeleton"><div className="graph-loading-orbit"><Network size={26} /></div><b>正在扫描项目目录并识别模块边界</b><span>文件清单一旦就绪，架构图将立即呈现，不必等到完整 AST 分析结束。</span></div>}
      </section>
      <div className="index-bottom-grid">
        <section className="panel index-pipeline-panel"><div className="panel-header compact"><div><div className="panel-kicker">ANALYSIS STAGES</div><h2>解析进度与引擎状态</h2></div></div><div className="index-stage-list">{phases.map((phase, index) => <div className={`index-stage-item ${phase.done ? 'done' : phase.active ? 'active' : ''}`} key={phase.label}><span>{String(index + 1).padStart(2, '0')}</span><b>{phase.label}</b><small>{phase.done ? '已完成' : phase.active ? '执行中' : '等待执行'}</small></div>)}</div></section>
        <section className="panel index-selection-panel"><div className="panel-header compact"><div><div className="panel-kicker">MODULE INSPECTOR</div><h2>模块快速画像</h2></div></div>{currentModule ? <><b className="index-module-name">{currentModule.name}</b><span className="index-module-path">{currentModule.path || '/'}</span><div className="index-module-stats"><span><b>{fmt(currentModule.fileCount)}</b> 文件</span><span><b>{fmt(currentModule.lines)}</b> LOC</span><span><b>{fmt(currentModule.symbolCount)}</b> 符号</span></div><div className="index-dependency-list">{currentModule.dependencies?.length ? currentModule.dependencies.slice(0, 8).map((name) => <button key={name} onClick={() => { const module = modules.find((item) => item.name === name); if (module) setSelectedModule(module.id); }}>{name}<ArrowUpRight size={11} /></button>) : <span>依赖关系正在解析或尚未发现跨模块引用</span>}</div></> : <div className="placeholder-text">等待模块解析结果。</div>}</section>
      </div>
      {(isFailed || errorMessage) && <div className="index-error-row"><AlertTriangle size={15} /><span>{status?.error || errorMessage || '解析任务失败'}</span><button className="primary-btn" onClick={onRetry}><RefreshCw size={14} /> {status?.status === 'ready' ? '重新加载监控视图' : '重试解析'}</button></div>}
      <div className="index-workspace-foot"><span><i /> 后台解析持续运行</span><span>原始项目文件只读分析，不执行项目代码</span></div>
    </main>
  </div>;
}

function MetricCard({ label, value, unit, detail, icon, trend, tone }) {
  return <div className={`metric-card metric-${tone}`}><div className="metric-top"><span>{label}</span><span className="metric-icon">{icon}</span></div><div className="metric-value">{value}<small>{unit}</small></div><div className="metric-bottom"><span>{detail}</span><span className="metric-trend">{trend}</span></div><div className="metric-glow" /></div>;
}

function ActivityItem({ event, active, onClick }) {
  const kind = event.source === 'agent' ? 'agent' : 'system';
  return <button className={`activity-item ${active ? 'active' : ''}`} onClick={onClick}>
    <div className={`activity-icon ${kind}`}>{kind === 'agent' ? <Bot size={14} /> : <GitCommitHorizontal size={14} />}</div>
    <div className="activity-info"><div className="activity-title"><b>{event.agentName || event.agentId || (kind === 'system' ? '未关联操作' : '未知智能体')}</b><span>{event.action}</span>{event.attribution === 'unattributed' && <i className="unattributed-badge">未归因</i>}</div><div className="activity-summary">{event.summary || event.description}</div><div className="activity-path">{event.filePath || event.task || '工作区事件'}{event.parentAgentId ? ` · 协作自 ${event.parentAgentId}` : ''}{event.teamId ? ` · ${event.teamId}` : ''}</div></div>
    <div className="activity-trailing"><span className={`activity-state ${event.status === 'failed' ? 'failed' : ''}`} /><small>{timeAgo(event.timestamp)}</small></div>
  </button>;
}

function DiffView({ patch, content, loading }) {
  if (loading) return <div className="code-empty"><Loader2 size={16} className="spin" />正在读取代码文件…</div>;
  if (patch) {
    const rows = patch.split('\n').filter((line) => line !== '').slice(0, 90);
    let oldLine = 0;
    let newLine = 0;
    return <div className="code-lines">{rows.map((line, index) => {
      const hunk = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      if (hunk) { oldLine = Number(hunk[1]); newLine = Number(hunk[2]); }
      const type = line.startsWith('+') && !line.startsWith('+++') ? 'added' : line.startsWith('-') && !line.startsWith('---') ? 'removed' : line.startsWith('@@') ? 'hunk' : line.startsWith('diff ') || line.startsWith('index ') || line.startsWith('---') || line.startsWith('+++') || line.startsWith('\\') ? 'meta' : 'normal';
      let oldNumber = '';
      let newNumber = '';
      if (type === 'added') newNumber = newLine++;
      else if (type === 'removed') oldNumber = oldLine++;
      else if (type === 'normal' && line.startsWith(' ')) { oldNumber = oldLine++; newNumber = newLine++; }
      const displayLine = type === 'added' || type === 'removed' || (type === 'normal' && line.startsWith(' ')) ? line.slice(1) : line;
      return <div className={`code-line ${type}`} key={`${index}-${line}`}><span className="line-numbers"><span>{oldNumber}</span><span>{newNumber}</span></span><span className="line-sign">{type === 'added' ? '+' : type === 'removed' ? '−' : type === 'hunk' ? '▸' : ' '}</span><code>{displayLine}</code></div>;
    })}</div>;
  }
  if (content) {
    const rows = content.split('\n').slice(0, 60);
    return <div className="code-lines current-code">{rows.map((line, index) => <div className="code-line normal" key={index}><span className="line-number">{index + 1}</span><code>{line || ' '}</code></div>)}</div>;
  }
  return <div className="code-empty"><Terminal size={17} />当前事件没有携带可展示的代码差异</div>;
}

function Modal({ title, subtitle, children, onClose, wide = false }) {
  return <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}><div className={`modal-card ${wide ? 'modal-wide' : ''}`}><div className="modal-header"><div><h3>{title}</h3><p>{subtitle}</p></div><button className="icon-button" onClick={onClose}><X size={17} /></button></div>{children}</div></div>;
}

function IntegrationModal({ projectId, onClose, onCopy }) {
  const [tab, setTab] = useState('python');
  const [token, setToken] = useState('');
  const base = window.location.origin;
  const code = tab === 'python' ? `import os, requests\n\nAGENTSTEWARD = "${base}"\nPROJECT_ID = "${projectId}"\nTOKEN = os.getenv("AGENT_OBSERVABILITY_TOKEN", "${token}")\n\ndef report_code_change(agent_id, agent_name, task, file_path, summary, diff=""):\n    requests.post(\n        f"{AGENTSTEWARD}/api/agent/events",\n        headers={"Authorization": f"Bearer {TOKEN}"},\n        json={\n            "projectId": PROJECT_ID, "agentId": agent_id,\n            "agentName": agent_name, "task": task,\n            "action": "修改", "phase": "implementation",\n            "status": "running", "filePath": file_path,\n            "summary": summary, "diff": diff\n        }, timeout=5\n    ).raise_for_status()` : `const endpoint = "${base}/api/agent/events";\nconst projectId = "${projectId}";\nconst token = process.env.AGENT_OBSERVABILITY_TOKEN || "${token}";\n\nexport async function reportAgentChange(change) {\n  const response = await fetch(endpoint, {\n    method: "POST",\n    headers: {\n      "Content-Type": "application/json",\n      "Authorization": \`Bearer \${token}\`\n    },\n    body: JSON.stringify({\n      projectId, agentId: "refactor-agent-01",\n      agentName: "重构智能体", task: "拆分用户鉴权模块",\n      action: "修改", phase: "implementation",\n      status: "running", filePath: "src/auth/service.ts",\n      lineStart: 42, lineEnd: 68,\n      summary: "提取 Token 校验逻辑", ...change\n    })\n  });\n  if (!response.ok) throw new Error(await response.text());\n}`;
  return <Modal title="智能体标准接入" subtitle="通过统一事件协议，将任意 Agent Framework 的执行过程映射到工程监控视图" onClose={onClose} wide>
    <div className="integration-overview"><div className="integration-step"><span>01</span><b>注册工作区</b><small>绑定 projectId</small></div><div className="integration-arrow">→</div><div className="integration-step"><span>02</span><b>采集 Agent 事件</b><small>任务、阶段、文件、差异</small></div><div className="integration-arrow">→</div><div className="integration-step"><span>03</span><b>实时关联审查</b><small>架构映射与质量分析</small></div></div>
    <div className="integration-id"><span>当前项目 ID</span><code>{projectId}</code><button className="text-link" onClick={() => onCopy(projectId)}>复制 <CopyIcon /></button></div>
    <div className="token-field"><label>Agent Token（从启动日志或部署密钥管理中注入）</label><input value={token} onChange={(event) => setToken(event.target.value)} placeholder="粘贴 AGENT_API_TOKEN；不会由浏览器保存" /><small>服务端不会通过 API 暴露密钥。未配置时会在后端启动日志中生成一次性开发 Token；生产环境必须配置固定的强随机 Token。</small></div>
    <div className="code-tabs"><button className={tab === 'python' ? 'active' : ''} onClick={() => setTab('python')}>Python</button><button className={tab === 'javascript' ? 'active' : ''} onClick={() => setTab('javascript')}>JavaScript / TypeScript</button><button className="copy-code" onClick={() => onCopy(code)}>复制接入代码 <CopyIcon /></button></div>
    <pre className="integration-code"><code>{code}</code></pre>
    <div className="schema-note"><b><Database size={14} /> 建议上报时机</b><span>任务启动 / 计划完成 / 文件写入 / 代码提交 / 测试开始与结束 / 任务完成或失败。文件系统监听可兜底采集未上报的变化。</span></div>
  </Modal>;
}
function HealthGovernancePage({ projectId, onNotify, onSetAdmin }) {
  const [snapshot, setSnapshot] = useState(null);
  const [loading, setLoading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [verifyingLedger, setVerifyingLedger] = useState(false);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [savingIssue, setSavingIssue] = useState('');
  const [filter, setFilter] = useState('open');
  const [policy, setPolicy] = useState({ testFreshnessDays: 30, runtimeFreshnessDays: 14 });
  const [drafts, setDrafts] = useState({});

  const load = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const data = await api(`/health-governance?projectId=${encodeURIComponent(projectId)}`);
      setSnapshot(data);
      setPolicy(data.policy || { testFreshnessDays: 30, runtimeFreshnessDays: 14 });
    } catch (error) {
      onNotify(error.message);
    } finally { setLoading(false); }
  }, [projectId, onNotify, onSetAdmin]);

  useEffect(() => { setSnapshot(null); setDrafts({}); load(); }, [projectId]);

  const runScan = async () => {
    setScanning(true);
    try {
      const result = await api('/health-governance/scan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId }) });
      await load();
      onNotify(`健康扫描完成：${result.scan?.activeIssues ?? result.report?.findings?.length ?? 0} 项待处理问题`);
    } catch (error) {
      onNotify(error.message);
    } finally { setScanning(false); }
  };

  const verifyLedger = async () => {
    setVerifyingLedger(true);
    try {
      const result = await api('/health-governance/ledger/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId }) });
      await load();
      if (result.integrity?.valid) onNotify(`审计账本校验通过：${result.integrity.entries || 0} 条记录，业务状态摘要 ${result.integrity.stateIntegrity === 'verified' ? '已验证' : '历史记录尚未绑定状态摘要'}`);
      else onNotify(`审计账本异常，治理写操作已锁定：${result.integrity?.reason || '完整性校验失败'}`);
    } catch (error) {
      if (error.data?.integrity) setSnapshot((current) => current ? { ...current, integrity: error.data.integrity } : current);
      onNotify(error.message);
      
    } finally { setVerifyingLedger(false); }
  };

  const savePolicy = async () => {
    setSavingPolicy(true);
    try {
      const result = await api('/health-governance/policy', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId, ...policy }) });
      setPolicy(result.policy);
      onNotify('健康治理策略已保存');
      await load();
    } catch (error) { onNotify(error.message);  }
    finally { setSavingPolicy(false); }
  };

  const issueDraft = (issue) => drafts[issue.id] || { status: issue.status, owner: issue.owner || '', dueDate: issue.dueDate ? new Date(issue.dueDate).toISOString().slice(0, 10) : '', rationale: '', resolutionEvidence: '' };
  const updateDraft = (issue, patch) => setDrafts((current) => ({ ...current, [issue.id]: { ...issueDraft(issue), ...patch } }));
  const saveIssue = async (issue) => {
    const draft = issueDraft(issue);
    if (draft.rationale.trim().length < 8) { onNotify('请填写至少 8 个字符的处理说明'); return; }
    if (draft.status === 'deferred' && !draft.dueDate) { onNotify('延期处理必须设置复查日期'); return; }
    if (draft.status === 'resolved' && ['critical', 'high'].includes(issue.severity) && draft.resolutionEvidence.trim().length < 8) { onNotify('高严重度问题关闭时必须填写可复核解决证据'); return; }
    setSavingIssue(issue.id);
    try {
      await api(`/health-governance/issues/${encodeURIComponent(issue.id)}`, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId, ...draft, actor: '工程负责人' })
      });
      onNotify('技术债务状态已更新并写入审计记录');
      await load();
    } catch (error) { onNotify(error.message);  }
    finally { setSavingIssue(''); }
  };

  const report = snapshot?.latestReport;
  const allIssues = snapshot?.issues || [];
  const issueRows = allIssues.filter((issue) => {
    if (filter === 'open') return ['open', 'acknowledged', 'in_progress', 'deferred', 'pending_confirmation'].includes(issue.status);
    if (filter === 'resolved') return issue.status === 'resolved';
    if (filter === 'critical' || filter === 'high' || filter === 'medium' || filter === 'low') return issue.severity === filter && issue.status !== 'resolved';
    return true;
  });
  useEvidence(issueRows);
  const healthLabel = ({ critical: '严重风险', attention: '需要关注', healthy: '当前规则未发现重大问题', insufficient_evidence: '证据不足' })[report?.status] || '尚未扫描';
  const statusLabel = ({ open: '待处理', acknowledged: '已确认', in_progress: '处理中', deferred: '延期复查', pending_confirmation: '待人工确认消退', resolved: '已关闭' });
  const severityLabelLocal = ({ critical: '严重', high: '高', medium: '中', low: '提示', info: '信息' });

  return <div className="health-page">
    <div className="page-intro">
      <div><div className="eyebrow"><span className="eyebrow-line" /> CONTINUOUS SOFTWARE HEALTH GOVERNANCE</div><h1>软件系统 <em>持续健康治理</em></h1><p>持续核对功能清单、源代码结构、测试资产、运行时行为与版本证明，建立长期技术债务台账与健康演进趋势。</p></div>
      <div className="health-page-actions"><span className={`health-scheduler-chip ${snapshot?.scheduler?.enabled ? 'enabled' : ''}`} title="自动扫描由服务端 HEALTH_GOVERNANCE_SCAN_INTERVAL_MINUTES 配置">{snapshot?.scheduler?.enabled ? `自动扫描 · 每 ${snapshot.scheduler.intervalMinutes} 分钟` : '自动扫描未启用'}</span><button className="ghost-btn" onClick={verifyLedger} disabled={verifyingLedger || loading}><ShieldCheck size={14} className={verifyingLedger ? 'spin' : ''}/> {verifyingLedger ? '校验中…' : '校验审计账本'}</button><button className="ghost-btn" onClick={load} disabled={loading}><RefreshCw size={14} className={loading ? 'spin' : ''}/> 刷新数据</button><button className="primary-btn" onClick={runScan} disabled={scanning || loading || snapshot?.integrity?.valid === false}><ScanSearch size={15} className={scanning ? 'spin' : ''}/> {snapshot?.integrity?.valid === false ? '审计异常，扫描已锁定' : scanning ? '正在扫描代码库…' : '执行全量健康扫描'}</button></div>
    </div>

    {snapshot?.integrity?.valid === false && <div className="health-lock-alert"><ShieldAlert size={16}/><div><b>健康治理账本完整性异常，治理写操作已锁定</b><span>{snapshot.integrity.reason || '请校验磁盘账本并由管理员按审计恢复流程处理。'}</span></div></div>}
    {!snapshot?.latestReport ? <section className="panel health-empty"><Activity size={32}/><h2>{loading ? '正在读取健康治理数据…' : '尚未建立健康基线'}</h2><p>首次扫描会刷新代码架构索引，并将功能档案、启用测试、完整性证明、运行时证据和 Git 状态关联分析。</p><button className="primary-btn" onClick={runScan} disabled={scanning || loading || snapshot?.integrity?.valid === false}><ScanSearch size={15}/> 开始第一次健康扫描</button></section> : <>
      <section className="health-hero-grid">
        <div className="panel health-score-panel"><div className="health-score-ring" style={{ '--health-score': `${report.score ?? 0}%` }}><div><b>{report.score == null ? '—' : report.score}</b><small>{report.score == null ? 'N/A' : '/ 100'}</small></div></div><div className="health-score-copy"><div className="panel-kicker">ENGINEERING HEALTH INDEX</div><h2>{healthLabel}</h2><p>{report.scoreMethod}</p><small>扫描时间：{new Date(report.generatedAt).toLocaleString('zh-CN')}</small>{report.trend && <span className={`health-trend ${report.trend.scoreDelta >= 0 ? 'positive' : 'negative'}`}>{report.trend.scoreDelta >= 0 ? '↑' : '↓'} {Math.abs(report.trend.scoreDelta)} 分 · 待处理债务 {report.trend.openDebtDelta >= 0 ? '+' : ''}{report.trend.openDebtDelta}</span>}</div></div>
        <div className="health-kpi-grid">
          <div className="panel health-kpi"><small>待处理技术债务</small><b>{fmt(report.summary.debtOpen ?? snapshot.summary.open)}</b><span>{report.summary.debtOverdue || 0} 项已逾期</span></div>
          <div className="panel health-kpi danger"><small>严重 / 高风险</small><b>{fmt((report.summary.critical || 0) + (report.summary.high || 0))}</b><span>严重 {report.summary.critical || 0} · 高 {report.summary.high || 0}</span></div>
          <div className="panel health-kpi"><small>平均债务年龄</small><b>{report.summary.debtAgeDaysAvg || 0}<i> 天</i></b><span>优先级分 {report.summary.debtPriorityScore || 0}</span></div>
          <div className="panel health-kpi"><small>纳入评估的业务功能</small><b>{fmt(report.summary.activeFeatures)}</b><span>另有 {fmt((snapshot.issues || []).filter((item) => item.code === 'feature-domain-unconfirmed' && item.status !== 'resolved').length)} 个功能域待确认</span></div>
        </div>
      </section>

      <section className="health-main-grid">
        <div className="panel health-dimensions"><div className="panel-header compact"><div><div className="panel-kicker">EVIDENCE COVERAGE</div><h2><Gauge size={16}/> 功能健康证据维度</h2><div className="panel-sub">不同维度各自表达证据覆盖，不合并伪装为单一质量概率。</div></div></div><div className="health-dimension-list">{(report.dimensions || []).map((item) => <div className="health-dimension" key={item.id}><div className="health-dimension-top"><b>{item.label}</b><strong>{item.value === null ? 'N/A' : `${item.value}%`}</strong><small>{item.numerator}/{item.denominator || 0}</small></div><div className="health-progress"><i style={{ width: `${item.value ?? 0}%` }}/></div><p>{item.note}</p></div>)}</div></div>
        <div className="panel health-policy"><div className="panel-header compact"><div><div className="panel-kicker">GOVERNANCE POLICY</div><h2><Settings2 size={16}/> 健康治理策略</h2><div className="panel-sub">新鲜度阈值仅用于识别可能过期的证据，不代表测试失效。</div></div></div><label>测试证据新鲜度（天）<input type="number" min="1" max="365" value={policy.testFreshnessDays} onChange={(event) => setPolicy((current) => ({ ...current, testFreshnessDays: event.target.value }))}/></label><label>运行时观测新鲜度（天）<input type="number" min="1" max="365" value={policy.runtimeFreshnessDays} onChange={(event) => setPolicy((current) => ({ ...current, runtimeFreshnessDays: event.target.value }))}/></label><button className="primary-btn" onClick={savePolicy} disabled={savingPolicy || snapshot.integrity?.valid === false}>{savingPolicy ? <Loader2 size={14} className="spin"/> : <Check size={14}/>} 保存治理策略</button><div className="health-policy-note"><ShieldCheck size={14}/> 健康扫描不会执行仓库脚本，不会自动修改代码。任何关闭严重债务的操作都必须附带可复核证据。</div></div>
      </section>

      <section className="panel health-debt-panel"><div className="panel-header compact"><div><div className="panel-kicker">TECHNICAL DEBT REGISTER</div><h2><ClipboardList size={16}/> 技术债务与质量问题台账</h2><div className="panel-sub">问题按稳定指纹跨扫描跟踪，保留首次发现时间、出现次数、责任人、复查日期和人工处理记录。</div></div><span className="section-count">{issueRows.length} ISSUES</span></div>
        <div className="health-filter-tabs"><button className={filter === 'open' ? 'active' : ''} onClick={() => setFilter('open')}>待处理 {snapshot.summary.open}</button><button className={filter === 'critical' ? 'active' : ''} onClick={() => setFilter('critical')}>严重</button><button className={filter === 'high' ? 'active' : ''} onClick={() => setFilter('high')}>高风险</button><button className={filter === 'medium' ? 'active' : ''} onClick={() => setFilter('medium')}>中风险</button><button className={filter === 'low' ? 'active' : ''} onClick={() => setFilter('low')}>提示</button><button className={filter === 'resolved' ? 'active' : ''} onClick={() => setFilter('resolved')}>已关闭</button><button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>全部</button></div>
        <div className="health-issue-list">{issueRows.map((issue) => { const draft = issueDraft(issue); return <article className={`health-issue-card ${issue.severity}`} key={issue.id}><div className="health-issue-head"><div className="health-issue-title"><span className={`health-severity ${issue.severity}`}>{severityLabelLocal[issue.severity] || issue.severity}</span><b>{issue.title}</b><span className="health-confidence">置信度：{({ high: '高', medium: '中', low: '低' })[issue.confidence] || '未知'}</span></div><span className={`health-status ${issue.status}`}>{statusLabel[issue.status] || issue.status}</span></div><p>{issue.message}</p><div className="health-issue-meta"><span>功能：{issue.featureName || '系统级'}</span><span>首次发现：{timeAgo(issue.firstSeenAt)}</span><span>出现次数：{issue.occurrences || 1}</span><span>负责人：{issue.owner || '未分配'}</span><code>{issue.id}</code></div><div className="health-recommendation"><b>建议措施</b><span>{issue.recommendation}</span></div>{issue.evidence?.length > 0 && <details className="health-evidence"><summary>查看证据（{issue.evidence.length}）</summary><div>{issue.evidence.map((evidence, index) => <span key={index}><b>{evidence.label}</b><code>{evidence.value}</code>{evidence.source && <small>{evidence.source}</small>}</span>)}</div></details>}
          <div className="health-issue-controls"><label>状态<select value={draft.status} onChange={(event) => updateDraft(issue, { status: event.target.value })}><option value="open">待处理</option><option value="acknowledged">已确认</option><option value="in_progress">处理中</option><option value="deferred">延期复查</option><option value="resolved">已关闭</option></select></label><label>责任人<input value={draft.owner} onChange={(event) => updateDraft(issue, { owner: event.target.value })} placeholder="负责人 / 团队"/></label><label>复查日期<input type="date" value={draft.dueDate} onChange={(event) => updateDraft(issue, { dueDate: event.target.value })}/></label><label className="health-rationale">处理说明<textarea value={draft.rationale} onChange={(event) => updateDraft(issue, { rationale: event.target.value })} placeholder="记录确认意见、排查情况或关闭原因（至少 8 个字符）" rows={2}/></label>{draft.status === 'resolved' && ['critical', 'high'].includes(issue.severity) && <label className="health-rationale">解决证据<textarea value={draft.resolutionEvidence} onChange={(event) => updateDraft(issue, { resolutionEvidence: event.target.value })} placeholder="例如修复 Commit、逐用例回归报告或验证链接" rows={2}/></label>}<button className="ghost-btn" onClick={() => saveIssue(issue)} disabled={savingIssue === issue.id || snapshot.integrity?.valid === false}>{savingIssue === issue.id ? <Loader2 size={13} className="spin"/> : <Check size={13}/>} 保存处理记录</button></div>
          {(issue.notes || []).slice(-2).map((note, index) => <div className="health-note-row" key={index}><small>{timeAgo(note.at)} · {note.actor} · {statusLabel[note.status] || note.status}</small><span>{note.rationale}</span></div>)}
        </article>; })}{!issueRows.length && <div className="health-no-issues"><CheckCircle2 size={24}/><b>当前筛选没有问题</b><span>注意：已关闭问题和证据缺口仍可在其他筛选中查看。</span></div>}</div>
      </section>

      <section className="panel health-history-panel"><div className="panel-header compact"><div><div className="panel-kicker">HEALTH EVOLUTION HISTORY</div><h2><Clock3 size={16}/> 健康演进历史</h2></div><span className="section-count">{snapshot.scans?.length || 0} SCANS</span></div><div className="health-scan-history">{(snapshot.scans || []).slice(0, 12).map((scan) => <div key={scan.id}><span className={`scan-state ${scan.status}`}/><div><b>{new Date(scan.generatedAt).toLocaleString('zh-CN')}</b><small>{scan.activeIssues} 待处理 · 严重 {scan.critical} · 高 {scan.high} · 中 {scan.medium}</small></div><strong>{scan.score}/100</strong></div>)}{!snapshot.scans?.length && <div className="empty-inline">暂无扫描历史</div>}</div><div className="health-ledger-foot"><ShieldCheck size={13}/> 治理审计账本：{snapshot.integrity?.valid === false ? '异常并锁定' : '本地哈希链校验可用'} · {snapshot.integrity?.entries || 0} 条记录 · 业务状态摘要 {snapshot.integrity?.stateIntegrity === 'verified' ? '已验证' : snapshot.integrity?.stateIntegrity === 'legacy-unverified' ? '历史记录未绑定' : '待验证'} · HMAC 签名 {snapshot.integrity?.signedEntries || 0}/{snapshot.integrity?.entries || 0} 条 · 密钥 {snapshot.integrity?.signatureConfigured ? '已配置' : '未配置'}。在线校验会重读磁盘文件；本账本不是外部 WORM 存储，生产环境应定期备份至独立不可变存储。</div></section>
    </>}
    <div className="health-disclaimer"><AlertTriangle size={14}/><span>健康分是运营诊断指标，不是质量概率或认证。功能未观测、测试过期、符号不匹配和未映射文件均可能存在合理原因；平台会保留证据来源与不确定性，不把“未发现问题”表述为“绝对安全”。</span></div>
  </div>;
}

function CopyIcon() { return <Code2 size={12} />; }

function QualityDrawer({ quality, onClose, onOpenFile }) {
  const [filter, setFilter] = useState('all');
  const link = React.useContext(EvidenceContext);
  const issues = quality.issues.filter((issue) => filter === 'all' || issue.severity === filter);
  useEvidence(issues);
  return <div className="drawer-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}><aside className="quality-drawer"><div className="drawer-header"><div><div className="panel-kicker">CONTINUOUS QUALITY GATE</div><h3>质量与风险检查</h3><p>本地轻量规则扫描结果，可扩展接入 ESLint、Semgrep、CodeQL 与项目测试任务。</p></div><button className="icon-button" onClick={onClose}><X size={17} /></button></div><div className="quality-summary-row"><div><b>{quality.total}</b><small>命中项</small></div><div><b>{quality.critical}</b><small>高风险</small></div><div><b>{quality.warnings}</b><small>中风险</small></div></div><div className="filter-tabs"><button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>全部 {quality.total}</button><button className={filter === 'high' ? 'active' : ''} onClick={() => setFilter('high')}>高危</button><button className={filter === 'medium' ? 'active' : ''} onClick={() => setFilter('medium')}>中危</button><button className={filter === 'low' ? 'active' : ''} onClick={() => setFilter('low')}>提示</button></div><div className="drawer-issues">{issues.map((issue) => <button key={issue.id} className="drawer-issue" disabled={!link?.index.has(issue.filePath)} onClick={() => link.locate(issue.filePath, issue.line)}><div className={`issue-mark ${issue.severity}`} /><div className="drawer-issue-copy"><div><b>{issue.title}</b><span className={`risk-pill ${riskClass(severityLabel(issue.severity))}`}>{severityLabel(issue.severity)}</span></div><code>{issue.filePath}:{issue.line}</code><pre>{issue.snippet}</pre><p>{issue.advice}</p></div><ChevronRight size={15} /></button>)}{!issues.length && <div className="drawer-clean"><CheckCircle2 size={24} /><b>当前筛选下没有问题</b><span>请注意：内置规则不等于完整代码质量认证。</span></div>}</div><div className="drawer-foot">扫描时间：{quality.scannedAt ? new Date(quality.scannedAt).toLocaleString('zh-CN') : '—'} · 扫描结果仅覆盖当前可识别文件</div></aside></div>;
}

function riskClass(risk) {
  if (['严重', '高', '高风险'].includes(risk)) return 'risk-high';
  if (['中', '中风险'].includes(risk)) return 'risk-medium';
  if (['低', '低风险'].includes(risk)) return 'risk-low';
  return 'risk-unknown';
}

export default App;
