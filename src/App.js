import React, { useEffect, useState, useRef, useMemo } from 'react';
import { Chart, registerables } from 'chart.js';
import { SankeyController, Flow } from 'chartjs-chart-sankey';
import { TreemapController, TreemapElement } from 'chartjs-chart-treemap';
import { MatrixController, MatrixElement } from 'chartjs-chart-matrix';
import { BoxPlotController, BoxAndWiskers, ViolinController, Violin } from '@sgratzl/chartjs-chart-boxplot';
import annotationPlugin from 'chartjs-plugin-annotation';
import ChartDataLabels from 'chartjs-plugin-datalabels';

Chart.register(
  ...registerables,
  SankeyController, Flow,
  TreemapController, TreemapElement,
  MatrixController, MatrixElement,
  BoxPlotController, BoxAndWiskers, ViolinController, Violin,
  annotationPlugin,
  ChartDataLabels
);

// datalabels는 등록하면 모든 차트에 켜지므로 기본은 끄고,
// 수치 표시가 필요한 차트에서만 options.plugins.datalabels.display를 true로 쓴다.
Chart.defaults.set('plugins.datalabels', { display: false });

// ---------------------------------------------------------------------------
// 차트 렌더링
// ---------------------------------------------------------------------------
const SafeChartComponent = React.memo(({ config }) => {
  const canvasRef = useRef(null);
  const chartInstance = useRef(null);

  useEffect(() => {
    if (canvasRef.current) {
      if (chartInstance.current) {
        chartInstance.current.destroy();
      }
      try {
        chartInstance.current = new Chart(canvasRef.current, config);
      } catch (e) {}
    }
    return () => {
      if (chartInstance.current) {
        chartInstance.current.destroy();
      }
    };
  }, [config]);

  return <canvas ref={canvasRef} />;
}, (prevProps, nextProps) => JSON.stringify(prevProps.config) === JSON.stringify(nextProps.config));

// ---------------------------------------------------------------------------
// 마크다운 -> HTML
// ---------------------------------------------------------------------------
const formatMarkdown = (text, isDark = false) => {
  if (!text) return '';

  const c = isDark ? {
    quoteBorder: '#818CF8', quoteBg: '#312E81', quoteText: '#C7D2FE',
    strong: '#F3F4F6',
    codeBg: '#450A0A', codeText: '#FCA5A5',
    bullet: '#818CF8', bulletText: '#D1D5DB',
    h3Text: '#F3F4F6', h3Bar: '#818CF8',
    h2Text: '#FFFFFF', h2Border: '#374151',
    hr: '#374151',
    tableBorder: '#374151', tableHeaderBg: '#1F2937', tableRowBg: '#111827',
    tableHeaderText: '#F9FAFB', tableCellText: '#D1D5DB', tableRowBorder: '#1F2937'
  } : {
    quoteBorder: '#6366F1', quoteBg: '#EEF2FF', quoteText: '#4338CA',
    strong: '#111827',
    codeBg: '#FEF2F2', codeText: '#EF4444',
    bullet: '#6366F1', bulletText: '#4B5563',
    h3Text: '#1F2937', h3Bar: '#6366F1',
    h2Text: '#111827', h2Border: '#EEF2FF',
    hr: '#E5E7EB',
    tableBorder: '#E5E7EB', tableHeaderBg: '#F8FAFC', tableRowBg: '#FFFFFF',
    tableHeaderText: '#111827', tableCellText: '#4B5563', tableRowBorder: '#F3F4F6'
  };

  let parsedText = text;

  parsedText = parsedText.replace(/---\s*(##+)/g, '---\n\n$1');
  parsedText = parsedText.replace(/\*-\s*-?/g, '\n- ');
  parsedText = parsedText.replace(/^[*\-•]\s*(#+)\s/gm, '$1 ');
  parsedText = parsedText.replace(/^[•\-*]\s*\n\s*/gm, '- ');

  parsedText = parsedText.replace(/^\s*>\s*(.*)/gm, `<div style="border-left: 4px solid ${c.quoteBorder}; background-color: ${c.quoteBg}; padding: 12px 16px; margin: 12px 0; color: ${c.quoteText}; border-radius: 0 8px 8px 0; font-weight: 500; font-size: 14px;">$1</div>`);

  const tableRegex = /((?:.*\|.*(?:\r?\n|$))+)/g;
  parsedText = parsedText.replace(tableRegex, (match) => {
    const lines = match.trim().split('\n');
    const hasSeparator = lines.some(line => line.match(/[-]{2,}/) && line.includes('|'));
    if (!hasSeparator) return match;

    let tableHtml = `<div style="overflow-x: auto; margin: 20px 0; border: 1px solid ${c.tableBorder}; border-radius: 12px; box-shadow: 0 2px 4px rgba(0,0,0,0.02);"><table style="width: 100%; border-collapse: collapse; text-align: left; font-size: 13.5px;">`;

    lines.forEach((line, index) => {
      const isSeparator = line.match(/[-]{2,}/) && line.includes('|');
      if (isSeparator) return;

      let cells = line.split('|');
      if (cells.length > 0 && cells[0].trim() === '') cells.shift();
      if (cells.length > 0 && cells[cells.length - 1].trim() === '') cells.pop();

      tableHtml += `<tr style="transition: background-color 0.2s; border-bottom: 1px solid ${c.tableRowBorder};">`;
      cells.forEach(cell => {
        const isHeader = index === 0;
        const tag = isHeader ? 'th' : 'td';
        const bg = isHeader ? `background-color: ${c.tableHeaderBg};` : `background-color: ${c.tableRowBg};`;
        const weight = isHeader ? `font-weight: 700; color: ${c.tableHeaderText};` : `color: ${c.tableCellText};`;

        const formattedCell = cell.trim().replace(/\*\*(.*?)(?:\*\*|$)/g, `<strong style="color: ${c.strong}; font-weight: 700;">$1</strong>`);
        tableHtml += `<${tag} style="padding: 14px 16px; font-variant-numeric: tabular-nums; ${bg} ${weight}">${formattedCell}</${tag}>`;
      });
      tableHtml += '</tr>';
    });

    tableHtml += '</table></div>';
    return tableHtml;
  });

  let html = parsedText
    .replace(/\*\*(.*?)(?:\*\*|$)/g, `<strong style="color: ${c.strong}; font-weight: 700;">$1</strong>`)
    .replace(/`([^`\n]+)`/g, `<code style="background-color: ${c.codeBg}; padding: 3px 6px; border-radius: 6px; color: ${c.codeText}; font-size: 0.85em; font-family: monospace; font-weight: 600;">$1</code>`)
    .replace(/^\s*[*\-•]\s+(.*)/gm, `<div style="margin-left: 4px; margin-bottom: 8px; color: ${c.bulletText}; display: flex; align-items: flex-start;"><span style="margin-right: 10px; color: ${c.bullet}; font-size: 15px; line-height: 1.5;">✦</span><span style="flex: 1; line-height: 1.6;">$1</span></div>`)
    .replace(/^#{3,6}\s+(.*)/gm, `<h3 style="margin-top: 28px; margin-bottom: 14px; font-size: 16px; font-weight: 700; color: ${c.h3Text}; display: flex; align-items: center; gap: 8px;"><span style="width: 4px; height: 16px; background-color: ${c.h3Bar}; border-radius: 4px;"></span>$1</h3>`)
    .replace(/^##\s+(.*)/gm, `<h2 style="margin-top: 36px; margin-bottom: 20px; font-size: 19px; font-weight: 800; color: ${c.h2Text}; border-bottom: 2px solid ${c.h2Border}; padding-bottom: 10px;">$1</h2>`)
    .replace(/^\s*---\s*$/gm, `<hr style="border: none; border-top: 2px dashed ${c.hr}; margin: 32px 0;" />`)
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\n/g, '<br/>')
    .replace(/<br\/>\s*(<div|<h|<hr|<table)/g, '$1')
    .replace(/(<\/div>|<\/h2>|<\/h3>|<hr[^>]*>|<\/table>)\s*<br\/>/g, '$1');

  return html;
};

// ---------------------------------------------------------------------------
// 메시지 파싱: 텍스트와 차트 조각을 나눈다
// ---------------------------------------------------------------------------
const SUGGESTIONS_BLOCK_REGEX = /```suggestions\s*([\s\S]*?)\s*```/;

const parseMessageContent = (rawMessage) => {
  let safeMessage = rawMessage;
  if (typeof safeMessage !== 'string') {
    if (Array.isArray(safeMessage)) {
      safeMessage = safeMessage.map(m => m.text || JSON.stringify(m)).join('\n');
    } else {
      safeMessage = JSON.stringify(safeMessage) || '';
    }
  }

  // 후속 질문 블록은 본문 파싱 전에 따로 떼어 낸다
  let suggestions = [];
  const suggestionsMatch = safeMessage.match(SUGGESTIONS_BLOCK_REGEX);
  if (suggestionsMatch) {
    try {
      const parsed = JSON.parse(suggestionsMatch[1]);
      if (Array.isArray(parsed)) {
        suggestions = parsed.filter(s => typeof s === 'string' && s.trim()).slice(0, 4);
      }
    } catch (e) {}
    safeMessage = safeMessage.replace(SUGGESTIONS_BLOCK_REGEX, '').trim();
  }

  const jsonSplitRegex = new RegExp("(?:`{1,3}json)\\s*([\\s\\S]*?)\\s*`{1,3}(?:\\n|$)", "");
  const parts = safeMessage.split(jsonSplitRegex);

  const items = [];
  parts.forEach((part, index) => {
    if (index % 2 === 0) {
      const trimmed = part.trim();
      if (trimmed) items.push({ type: 'text', raw: trimmed });
    } else {
      try {
        let jsonString = part;
        jsonString = jsonString.replace(/"callback"\s*:\s*function[^}]*}/g, '"callback": null');
        jsonString = jsonString.replace(/"label"\s*:\s*function[^}]*}/g, '"label": null');

        const chartConfig = JSON.parse(jsonString);

        if (chartConfig.options?.plugins?.tooltip?.callbacks) delete chartConfig.options.plugins.tooltip.callbacks;
        if (chartConfig.options?.tooltips?.callbacks) delete chartConfig.options.tooltips.callbacks;
        if (chartConfig.options?.scales) {
          for (const axis in chartConfig.options.scales) {
            if (chartConfig.options.scales[axis]?.ticks?.callback) delete chartConfig.options.scales[axis].ticks.callback;
          }
        }
        if (chartConfig.options?.plugins?.title) chartConfig.options.plugins.title.display = false;
        if (chartConfig.options?.title) chartConfig.options.title.display = false;

        items.push({ type: 'chart', config: chartConfig });
      } catch (error) {
        items.push({ type: 'error' });
      }
    }
  });

  return { items, suggestions };
};

// 스트리밍 중에는 아직 닫히지 않은 코드펜스가 화면에 그대로 보이므로
// 짝이 맞지 않는 마지막 펜스부터는 잘라서 렌더링한다.
const stripTrailingIncompleteFence = (text) => {
  const fenceCount = (text.match(/```/g) || []).length;
  if (fenceCount % 2 === 1) {
    const lastFenceIdx = text.lastIndexOf('```');
    return text.slice(0, lastFenceIdx);
  }
  return text;
};

// ---------------------------------------------------------------------------
// 아이콘
// ---------------------------------------------------------------------------
const DownloadIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
    <polyline points="7 10 12 15 17 10"></polyline>
    <line x1="12" y1="15" x2="12" y2="3"></line>
  </svg>
);

const ExpandIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="15 3 21 3 21 9"></polyline>
    <polyline points="9 21 3 21 3 15"></polyline>
    <line x1="21" y1="3" x2="14" y2="10"></line>
    <line x1="3" y1="21" x2="10" y2="14"></line>
  </svg>
);

const CloseIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="18" y1="6" x2="6" y2="18"></line>
    <line x1="6" y1="6" x2="18" y2="18"></line>
  </svg>
);

const SendIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <line x1="22" y1="2" x2="11" y2="13"></line>
    <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
  </svg>
);

const DatabaseIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
    <ellipse cx="12" cy="5" rx="9" ry="3"></ellipse>
    <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"></path>
    <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"></path>
  </svg>
);

const ChevronDownIcon = ({ color }) => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={color || "currentColor"} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
    <polyline points="6 9 12 15 18 9"></polyline>
  </svg>
);

const CpuIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
    <rect x="4" y="4" width="16" height="16" rx="2"></rect>
    <rect x="9" y="9" width="6" height="6"></rect>
    <line x1="9" y1="1" x2="9" y2="4"></line><line x1="15" y1="1" x2="15" y2="4"></line>
    <line x1="9" y1="20" x2="9" y2="23"></line><line x1="15" y1="20" x2="15" y2="23"></line>
    <line x1="20" y1="9" x2="23" y2="9"></line><line x1="20" y1="14" x2="23" y2="14"></line>
    <line x1="1" y1="9" x2="4" y2="9"></line><line x1="1" y1="14" x2="4" y2="14"></line>
  </svg>
);

const GearIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="3"></circle>
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
  </svg>
);

const PrinterIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="6 9 6 2 18 2 18 9"></polyline>
    <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"></path>
    <rect x="6" y="14" width="12" height="8"></rect>
  </svg>
);

const MoonIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
  </svg>
);

const SunIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="5"></circle>
    <line x1="12" y1="1" x2="12" y2="3"></line><line x1="12" y1="21" x2="12" y2="23"></line>
    <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line>
    <line x1="1" y1="12" x2="3" y2="12"></line><line x1="21" y1="12" x2="23" y2="12"></line>
    <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line>
  </svg>
);

const TargetIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
    <circle cx="12" cy="12" r="10"></circle>
    <circle cx="12" cy="12" r="6"></circle>
    <circle cx="12" cy="12" r="2"></circle>
  </svg>
);

const SparkleIcon = (props) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#6366F1" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '8px' }} {...props}>
    <path d="M12 2l3 7 7 3-7 3-3 7-3-7-7-3 7-3z"></path>
  </svg>
);

// ---------------------------------------------------------------------------
// 도구 호출 인자 디버그 뷰
// ---------------------------------------------------------------------------
const StepDebugView = ({ debug, isDark }) => {
  const [expanded, setExpanded] = useState(false);
  if (!debug) return null;

  return (
    <div style={{ marginTop: '6px' }}>
      <button
        onClick={(e) => { e.stopPropagation(); setExpanded(!expanded); }}
        style={{
          fontSize: '11.5px', fontWeight: '600', color: isDark ? '#818CF8' : '#6366F1',
          background: 'none', border: 'none', padding: '2px 0', cursor: 'pointer',
          display: 'flex', alignItems: 'center', gap: '4px'
        }}
      >
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" style={{ transform: expanded ? 'rotate(90deg)' : 'rotate(0deg)', transition: 'transform 0.15s' }}>
          <polyline points="9 18 15 12 9 6"></polyline>
        </svg>
        {expanded ? '호출 인자 숨기기' : '호출 인자 보기'}
      </button>
      {expanded && (
        <pre style={{
          margin: '6px 0 0 0', padding: '10px 12px', borderRadius: '8px', fontSize: '11.5px', lineHeight: '1.5',
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
          backgroundColor: isDark ? '#0B0F19' : '#F8FAFC',
          border: `1px solid ${isDark ? '#374151' : '#E5E7EB'}`,
          color: isDark ? '#A5B4FC' : '#4338CA',
          overflowX: 'auto', whiteSpace: 'pre'
        }}>
          {JSON.stringify(debug, null, 2)}
        </pre>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 프로세스 로그
// ---------------------------------------------------------------------------
const ProcessLog = ({ steps, isStreaming, isDark }) => {
  const [isOpen, setIsOpen] = useState(false);

  if (!steps || steps.length === 0) return null;

  const c = {
    text: isDark ? '#9CA3AF' : '#6B7280',
    textFaint: isDark ? '#6B7280' : '#9CA3AF',
    lineColor: isDark ? '#374151' : '#E5E7EB',
    dotBg: isDark ? '#1F2937' : '#FFFFFF',
    accent: '#818CF8',
  };

  const stepCountLabel = `${steps.length}단계`;
  const summaryText = isStreaming ? steps[steps.length - 1].content : `분석 완료 (${stepCountLabel})`;

  return (
    <div style={{ marginBottom: '16px' }}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        style={{ width: '100%', padding: '4px 0', backgroundColor: 'transparent', border: 'none', textAlign: 'left', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', color: c.text, fontSize: '13.5px', transition: 'color 0.2s' }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: 0, whiteSpace: 'normal', overflowWrap: 'anywhere', wordBreak: 'break-word', paddingRight: '16px' }}>
          {!isOpen && isStreaming && (
            <span className="streaming-active" style={{ display: 'flex', alignItems: 'center' }}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={c.accent} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline>
              </svg>
            </span>
          )}
          {!isOpen && !isStreaming && (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={c.text} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline>
            </svg>
          )}
          <span className={!isOpen && isStreaming ? "streaming-active" : ""} style={{ fontWeight: '500', color: c.text }}>
            {isOpen ? `진행 내역 (${stepCountLabel})` : summaryText}
          </span>
        </span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={c.textFaint} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)', transition: 'transform 0.2s', flexShrink: 0 }}>
          <polyline points="6 9 12 15 18 9"></polyline>
        </svg>
      </button>

      {isOpen && (
        <div style={{ padding: '12px 4px', backgroundColor: 'transparent' }}>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {steps.map((step, idx) => {
              const isLast = idx === steps.length - 1;
              const isDoneStep = step.content.includes('완료');
              const isCurrent = isLast && isStreaming;

              return (
                <div key={idx} style={{ display: 'flex', gap: '16px', position: 'relative', paddingBottom: isLast && !isStreaming ? '0' : '24px' }}>
                  {(!isLast || isStreaming) && (
                    <div style={{ position: 'absolute', left: '7px', top: '24px', bottom: '0', width: '2px', backgroundColor: c.lineColor }}></div>
                  )}
                  <div style={{ position: 'relative', zIndex: 1, backgroundColor: c.dotBg, marginTop: '2px' }}>
                    {isDoneStep ? (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={c.textFaint} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="20 6 9 17 4 12"></polyline>
                      </svg>
                    ) : (
                      <span className={isCurrent ? "streaming-active" : ""} style={{ display: 'inline-flex' }}>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={isCurrent ? c.accent : c.textFaint} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline>
                        </svg>
                      </span>
                    )}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className={isCurrent ? "streaming-active" : ""} style={{ fontSize: '13px', color: isCurrent ? (isDark ? '#C7D2FE' : '#4338CA') : c.text, lineHeight: '1.6', fontWeight: isCurrent ? '600' : '400' }}>
                      {step.content}
                    </div>
                    <StepDebugView debug={step.debug} isDark={isDark} />
                  </div>
                </div>
              );
            })}

            {!isStreaming && (
              <div style={{ display: 'flex', gap: '16px', position: 'relative', marginTop: '8px' }}>
                <div style={{ position: 'relative', zIndex: 1, backgroundColor: c.dotBg, marginTop: '2px' }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={c.textFaint} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline>
                  </svg>
                </div>
                <div style={{ flex: 1, fontSize: '13px', color: c.text, fontWeight: '500', lineHeight: '1.6' }}>
                  분석 완료 ({stepCountLabel})
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 차트 카드 (헤더바 + 다운로드 + 전체화면)
// ---------------------------------------------------------------------------
const ChartCard = ({ config, isDark }) => {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const containerRef = useRef(null);

  const title = config?.options?.plugins?.title?.text || config?.options?.title?.text || '분석 차트';

  const handleDownload = (e) => {
    e.stopPropagation();
    const canvas = containerRef.current?.querySelector('canvas');
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `${title.replace(/[^\w가-힣-]+/g, '_')}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const cardBg = isDark ? '#1F2937' : '#FFFFFF';
  const cardBorder = isDark ? '#374151' : '#E5E7EB';
  const titleColor = isDark ? '#F3F4F6' : '#111827';
  const iconColor = isDark ? '#9CA3AF' : '#6B7280';

  const card = (
    <div
      ref={isFullscreen ? null : containerRef}
      style={{
        width: '100%', height: '100%', minHeight: '320px',
        backgroundColor: cardBg, borderRadius: '16px', border: `1px solid ${cardBorder}`,
        boxShadow: isDark ? 'none' : '0 10px 15px -3px rgba(0, 0, 0, 0.05), 0 4px 6px -2px rgba(0, 0, 0, 0.025)',
        boxSizing: 'border-box', display: 'flex', flexDirection: 'column', overflow: 'hidden'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 18px', borderBottom: `1px solid ${cardBorder}` }}>
        <span style={{ fontSize: '13px', fontWeight: '700', color: titleColor, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {title}
        </span>
        <div style={{ display: 'flex', gap: '4px', flexShrink: 0 }}>
          <button onClick={handleDownload} title="PNG로 다운로드" aria-label="PNG로 다운로드" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '26px', height: '26px', background: 'none', border: 'none', borderRadius: '6px', color: iconColor, cursor: 'pointer' }}>
            <DownloadIcon />
          </button>
          <button onClick={(e) => { e.stopPropagation(); setIsFullscreen(!isFullscreen); }} title={isFullscreen ? "닫기" : "전체화면"} aria-label={isFullscreen ? "닫기" : "전체화면"} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: '26px', height: '26px', background: 'none', border: 'none', borderRadius: '6px', color: iconColor, cursor: 'pointer' }}>
            {isFullscreen ? <CloseIcon /> : <ExpandIcon />}
          </button>
        </div>
      </div>
      <div style={{ flex: 1, padding: '18px', position: 'relative', minHeight: 0 }}>
        <SafeChartComponent config={config} />
      </div>
    </div>
  );

  if (!isFullscreen) return card;

  return (
    <div onClick={() => setIsFullscreen(false)} style={{ position: 'fixed', inset: 0, zIndex: 1000, backgroundColor: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '40px' }}>
      <div ref={containerRef} onClick={(e) => e.stopPropagation()} style={{ width: '100%', maxWidth: '900px', height: '70vh' }}>
        {card}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 메시지 렌더러: 텍스트와 차트를 순서대로 그린다
// ---------------------------------------------------------------------------
const MessageRenderer = React.memo(({ message, isDark, isStreaming, isLatest, onSuggestionClick }) => {
  let safeMessage = typeof message === 'string' ? message : '';
  if (typeof message !== 'string') {
    safeMessage = Array.isArray(message) ? message.map(m => m.text || JSON.stringify(m)).join('\n') : (JSON.stringify(message) || '');
  }
  if (isStreaming) safeMessage = stripTrailingIncompleteFence(safeMessage);

  const { items, suggestions } = useMemo(() => parseMessageContent(safeMessage), [safeMessage]);
  const textColor = isDark ? '#D1D5DB' : '#374151';

  // 연속된 차트가 2개면 나란히, 그 외에는 위아래로 쌓는다
  const groups = [];
  let i = 0;
  while (i < items.length) {
    if (items[i].type === 'chart') {
      let j = i;
      while (j < items.length && items[j].type === 'chart') j++;
      const run = items.slice(i, j);
      if (run.length === 2) {
        groups.push({ type: 'chart-grid', items: run });
      } else {
        run.forEach(it => groups.push({ type: 'chart-single', item: it }));
      }
      i = j;
    } else {
      groups.push({ type: items[i].type === 'text' ? 'text' : 'error', item: items[i] });
      i++;
    }
  }

  const rendered = groups.map((g, index) => {
    if (g.type === 'text') {
      return (
        <div key={index} style={{ lineHeight: '1.75', color: textColor, fontSize: '15px', overflowWrap: 'anywhere', wordBreak: 'break-word', minWidth: 0, fontVariantNumeric: 'tabular-nums' }} dangerouslySetInnerHTML={{ __html: formatMarkdown(g.item.raw, isDark) }} />
      );
    }
    if (g.type === 'error') {
      return (
        <div key={index} style={{ backgroundColor: isDark ? '#450A0A' : '#FEF2F2', border: `1px solid ${isDark ? '#7F1D1D' : '#F87171'}`, color: isDark ? '#FCA5A5' : '#991B1B', padding: '16px', borderRadius: '8px', fontSize: '13px' }}>
          <strong>[차트 렌더링 실패]</strong> AI가 차트 데이터를 잘못 생성했습니다.
        </div>
      );
    }
    if (g.type === 'chart-single') {
      return (
        <div key={index} className="print-avoid-break" style={{ width: '100%', minHeight: '320px', display: 'flex' }}>
          <ChartCard config={g.item.config} isDark={isDark} />
        </div>
      );
    }
    if (g.type === 'chart-grid') {
      return (
        <div key={index} className="chart-grid-2 print-avoid-break" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
          {g.items.map((it, gi) => (
            <div key={gi} style={{ minHeight: '260px', display: 'flex' }}>
              <ChartCard config={it.config} isDark={isDark} />
            </div>
          ))}
        </div>
      );
    }
    return null;
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px', width: '100%' }}>
      {rendered}
      {!isStreaming && isLatest && suggestions.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '4px' }}>
          <span style={{ fontSize: '12px', fontWeight: '600', color: isDark ? '#6B7280' : '#9CA3AF' }}>이어서 물어보면 좋은 질문</span>
          {suggestions.map((s, si) => (
            <button
              key={si}
              onClick={() => onSuggestionClick && onSuggestionClick(s)}
              style={{
                display: 'flex', alignItems: 'flex-start', gap: '8px', width: '100%', boxSizing: 'border-box',
                padding: '10px 14px', borderRadius: '12px', textAlign: 'left',
                border: `1px solid ${isDark ? '#374151' : '#E5E7EB'}`,
                backgroundColor: isDark ? '#1F2937' : '#F9FAFB',
                color: isDark ? '#D1D5DB' : '#4B5563',
                fontSize: '13px', fontWeight: '500', lineHeight: '1.5', cursor: 'pointer', transition: 'all 0.15s ease'
              }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={isDark ? '#818CF8' : '#6366F1'} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: '3px' }}>
                <polyline points="9 18 15 12 9 6"></polyline>
              </svg>
              <span>{s}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
});

// ---------------------------------------------------------------------------
// 드롭다운 (키보드 이동 지원)
// ---------------------------------------------------------------------------
const CustomDropdown = ({ value, onChange, options, icon, isDark, disabled, accentColor, pillStyle, textStyle, emptyLabel }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const rootRef = useRef(null);
  const triggerRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  useEffect(() => {
    if (isOpen) listRef.current?.focus();
  }, [isOpen]);

  const selected = options.find(o => o.value === value);
  const accent = accentColor || '#6366F1';

  const panelBg = isDark ? '#1F2937' : '#FFFFFF';
  const panelBorder = isDark ? '1px solid #374151' : '1px solid #E5E7EB';
  const itemText = isDark ? '#E5E7EB' : '#374151';
  const itemHoverBg = isDark ? '#374151' : '#F3F4F6';
  const itemSelectedBg = isDark ? 'rgba(99, 102, 241, 0.18)' : 'rgba(99, 102, 241, 0.08)';

  const openMenu = () => {
    if (disabled || options.length === 0) return;
    const currentIdx = options.findIndex(o => o.value === value);
    setHighlightIdx(currentIdx >= 0 ? currentIdx : 0);
    setIsOpen(true);
  };

  const handleTriggerKeyDown = (e) => {
    if (disabled || options.length === 0) return;
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
      e.preventDefault();
      openMenu();
    }
  };

  const handleListKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
      triggerRef.current?.focus();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIdx(i => Math.min(i + 1, options.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIdx(i => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (highlightIdx >= 0 && options[highlightIdx]) {
        onChange(options[highlightIdx].value);
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    }
  };

  return (
    <div ref={rootRef} style={{ position: 'relative' }}>
      <div
        ref={triggerRef}
        tabIndex={disabled ? -1 : 0}
        role="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={() => (isOpen ? setIsOpen(false) : openMenu())}
        onKeyDown={handleTriggerKeyDown}
        style={{ ...pillStyle, opacity: disabled ? 0.6 : 1, cursor: disabled || options.length === 0 ? 'default' : 'pointer', outline: 'none' }}
      >
        {icon}
        <span style={{ ...textStyle, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {selected ? selected.label : (emptyLabel || '선택 없음')}
        </span>
        {options.length > 0 && <ChevronDownIcon color={textStyle?.color} />}
      </div>

      {isOpen && options.length > 0 && (
        <div
          ref={listRef}
          role="listbox"
          tabIndex={-1}
          onKeyDown={handleListKeyDown}
          style={{
            position: 'absolute', top: 'calc(100% + 6px)', left: 0, minWidth: '100%',
            backgroundColor: panelBg, border: panelBorder, borderRadius: '12px',
            boxShadow: isDark ? '0 12px 24px rgba(0,0,0,0.4)' : '0 12px 24px rgba(0,0,0,0.12)',
            padding: '6px', zIndex: 50, maxHeight: '260px', overflowY: 'auto', outline: 'none'
          }}
        >
          {options.map((opt, i) => {
            const isSelected = opt.value === value;
            const isHighlighted = i === highlightIdx;
            return (
              <div
                key={opt.value}
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setHighlightIdx(i)}
                onClick={() => { onChange(opt.value); setIsOpen(false); triggerRef.current?.focus(); }}
                style={{
                  padding: '9px 12px', borderRadius: '8px', fontSize: '13px',
                  fontWeight: isSelected ? '700' : '500', fontFamily: 'inherit',
                  color: isSelected ? accent : itemText,
                  backgroundColor: isHighlighted ? itemHoverBg : (isSelected ? itemSelectedBg : 'transparent'),
                  cursor: 'pointer', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                  transition: 'background-color 0.1s ease'
                }}
              >
                {opt.label}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 설정 메뉴 (모델 선택, 테마 전환)
// ---------------------------------------------------------------------------
const SettingsMenu = ({ isDark, selectedProvider, onChangeProvider, isDarkMode, onToggleDark, isLoading, buttonStyle }) => {
  const [isOpen, setIsOpen] = useState(false);
  const rootRef = useRef(null);

  useEffect(() => {
    const handler = (e) => { if (rootRef.current && !rootRef.current.contains(e.target)) setIsOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const panelBg = isDark ? '#1F2937' : '#FFFFFF';
  const panelBorder = isDark ? '1px solid #374151' : '1px solid #E5E7EB';
  const labelColor = isDark ? '#9CA3AF' : '#6B7280';

  return (
    <div ref={rootRef} style={{ position: 'relative' }}>
      <button onClick={() => setIsOpen(!isOpen)} style={buttonStyle} title="설정" aria-label="설정">
        <GearIcon />
      </button>
      {isOpen && (
        <div style={{ position: 'absolute', top: 'calc(100% + 8px)', right: 0, width: '230px', backgroundColor: panelBg, border: panelBorder, borderRadius: '12px', boxShadow: isDark ? '0 12px 24px rgba(0,0,0,0.4)' : '0 12px 24px rgba(0,0,0,0.12)', padding: '14px', zIndex: 60 }}>
          <div style={{ fontSize: '11px', fontWeight: '700', color: labelColor, textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: '8px' }}>모델</div>
          <CustomDropdown
            value={selectedProvider}
            onChange={onChangeProvider}
            options={[{ value: 'gemini-flash', label: 'Gemini 3.5 Flash' }, { value: 'gemini-pro', label: 'Gemini 3.1 Pro' }]}
            icon={<CpuIcon />}
            isDark={isDark}
            disabled={isLoading}
            accentColor="#6366F1"
            pillStyle={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 10px', borderRadius: '8px', border: isDark ? '1px solid #374151' : '1px solid #E5E7EB', backgroundColor: isDark ? '#111827' : '#F9FAFB' }}
            textStyle={{ color: isDark ? '#E5E7EB' : '#374151', fontSize: '13px', fontWeight: '600' }}
          />
          <div style={{ fontSize: '11px', fontWeight: '700', color: labelColor, textTransform: 'uppercase', letterSpacing: '0.04em', margin: '16px 0 8px' }}>테마</div>
          <button
            onClick={onToggleDark}
            style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 10px', borderRadius: '8px', border: isDark ? '1px solid #374151' : '1px solid #E5E7EB', backgroundColor: isDark ? '#111827' : '#F9FAFB', color: isDark ? '#E5E7EB' : '#374151', fontSize: '13px', fontWeight: '600', cursor: 'pointer' }}
          >
            <span>{isDarkMode ? '다크 모드' : '라이트 모드'}</span>
            {isDarkMode ? <MoonIcon /> : <SunIcon />}
          </button>
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// App
// ---------------------------------------------------------------------------
const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || "http://127.0.0.1:8080";

function App() {
  const [isInitialized, setIsInitialized] = useState(false);
  const [contextDatasources, setContextDatasources] = useState([]);
  const [selectedDatasource, setSelectedDatasource] = useState("");
  const [selectedMarksContext, setSelectedMarksContext] = useState("");

  const [userInput, setUserInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [selectedProvider, setSelectedProvider] = useState("gemini-flash");

  // 기본은 라이트 모드, 설정 메뉴에서 전환
  const [isDarkMode, setIsDarkMode] = useState(false);

  // 일부 브라우저는 인쇄(PDF 저장) 때 canvas 차트를 빠뜨린다.
  // 인쇄 직전에 canvas를 이미지로 바꾸고, 끝나면 되돌린다.
  useEffect(() => {
    const handleBeforePrint = () => {
      document.querySelectorAll('canvas').forEach((canvas) => {
        try {
          const dataUrl = canvas.toDataURL('image/png');
          const img = document.createElement('img');
          img.src = dataUrl;
          img.setAttribute('data-print-substitute', 'true');
          img.style.width = '100%';
          img.style.height = 'auto';
          img.style.display = 'block';
          canvas.style.display = 'none';
          canvas.insertAdjacentElement('afterend', img);
        } catch (e) {
          // 아직 그려지지 않은 canvas는 그대로 둔다
        }
      });
    };
    const handleAfterPrint = () => {
      document.querySelectorAll('img[data-print-substitute="true"]').forEach((img) => img.remove());
      document.querySelectorAll('canvas').forEach((canvas) => { canvas.style.display = ''; });
    };
    window.addEventListener('beforeprint', handleBeforePrint);
    window.addEventListener('afterprint', handleAfterPrint);
    return () => {
      window.removeEventListener('beforeprint', handleBeforePrint);
      window.removeEventListener('afterprint', handleAfterPrint);
    };
  }, []);

  const abortControllerRef = useRef(null);

  // 세션 상태: 'bootstrapping' | 'auth_required' | 'ready' | 'error'
  // 로그인이 없는 백엔드(v1, v2)는 시작하자마자 ready를 돌려준다.
  const [sessionId, setSessionId] = useState(null);
  const [sessionStatus, setSessionStatus] = useState('bootstrapping');
  const [authUrl, setAuthUrl] = useState(null);
  const [sessionError, setSessionError] = useState(null);
  const pollTimerRef = useRef(null);
  const [isPolling, setIsPolling] = useState(false);

  const SESSION_STORAGE_KEY = 'tableau_ai_session_id';

  const startSession = async () => {
    setSessionStatus('bootstrapping');
    setSessionError(null);
    try {
      const res = await fetch(`${BACKEND_URL}/session/start`, { method: 'POST' });
      const data = await res.json();
      setSessionId(data.session_id);
      setSessionStatus(data.status);
      setAuthUrl(data.auth_url || null);
      setSessionError(data.error || null);
      try { localStorage.setItem(SESSION_STORAGE_KEY, data.session_id); } catch (e) {}
    } catch (e) {
      setSessionStatus('error');
      setSessionError('백엔드 서버에 연결할 수 없습니다. 서버가 실행 중인지 확인해 주세요.');
    }
  };

  // 저장된 세션이 아직 유효하면 이어서 쓰고, 없거나 만료됐으면(404) 새로 시작한다.
  // 새로고침할 때마다 로그인 창이 뜨지 않게 하기 위함.
  const resumeOrStartSession = async () => {
    let savedId = null;
    try { savedId = localStorage.getItem(SESSION_STORAGE_KEY); } catch (e) {}

    if (!savedId) {
      await startSession();
      return;
    }

    setSessionStatus('bootstrapping');
    setSessionError(null);
    try {
      const res = await fetch(`${BACKEND_URL}/session/status?session_id=${encodeURIComponent(savedId)}`);
      if (res.status === 404) {
        try { localStorage.removeItem(SESSION_STORAGE_KEY); } catch (e) {}
        await startSession();
        return;
      }
      const data = await res.json();
      setSessionId(savedId);
      setSessionStatus(data.status);
      setAuthUrl(data.auth_url || null);
      setSessionError(data.error || null);
    } catch (e) {
      setSessionStatus('error');
      setSessionError('백엔드 서버에 연결할 수 없습니다. 서버가 실행 중인지 확인해 주세요.');
    }
  };

  // 처음 열릴 때 세션 시작
  useEffect(() => {
    resumeOrStartSession();
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    };
  }, []);

  // 로그인 창을 연 뒤 완료될 때까지 2초마다 상태 확인
  const handleStartLogin = () => {
    if (authUrl) {
      window.open(authUrl, '_blank', 'width=520,height=680');
    }
    if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    setIsPolling(true);
    pollTimerRef.current = setInterval(async () => {
      try {
        const res = await fetch(`${BACKEND_URL}/session/status?session_id=${encodeURIComponent(sessionId)}`);
        const data = await res.json();
        setSessionStatus(data.status);
        setAuthUrl(data.auth_url || null);
        setSessionError(data.error || null);
        if (data.status === 'ready' || data.status === 'error') {
          clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
          setIsPolling(false);
        }
      } catch (e) {
        // 일시적인 네트워크 오류는 다음 확인에서 다시 시도
      }
    }, 2000);
  };

  const [chatHistory, setChatHistory] = useState([
    { role: 'assistant', message: '안녕하세요. 태블로 데이터 분석 어시스턴트입니다.\n연결을 확인하고 있습니다...', steps: [], isStreaming: false }
  ]);

  const messagesEndRef = useRef(null);
  const chatScrollRef = useRef(null);
  const isNearBottomRef = useRef(true);
  const prevHistoryLengthRef = useRef(0);

  const scrollToBottom = (smooth = true) => {
    messagesEndRef.current?.scrollIntoView({ behavior: smooth ? "smooth" : "auto" });
  };

  const handleChatScroll = () => {
    const el = chatScrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    isNearBottomRef.current = distanceFromBottom < 120;
  };

  useEffect(() => {
    const lengthIncreased = chatHistory.length > prevHistoryLengthRef.current;
    prevHistoryLengthRef.current = chatHistory.length;

    if (lengthIncreased) {
      isNearBottomRef.current = true;
      scrollToBottom(true);
    } else if (isNearBottomRef.current) {
      scrollToBottom(false);
    }
  }, [chatHistory, isLoading]);

  useEffect(() => {
    if (window.tableau && window.tableau.extensions) {
      window.tableau.extensions.initializeAsync({
        configure: () => {}
      }).then(async () => {
        const dashboard = window.tableau.extensions.dashboardContent.dashboard;
        const unregisterHandlers = [];

        try {
          const dsNamesSet = new Set();
          const worksheets = dashboard.worksheets;

          for (const ws of worksheets) {
            const dataSources = await ws.getDataSourcesAsync();
            dataSources.forEach(ds => dsNamesSet.add(ds.name));

            const unregister = ws.addEventListener(window.tableau.TableauEventType.MarkSelectionChanged, async (marksEvent) => {
              try {
                const marks = await marksEvent.getMarksAsync();

                if (!marks || marks.data.length === 0 || marks.data[0].data.length === 0) {
                  setSelectedMarksContext("");
                  return;
                }

                const sourceWorksheet = marksEvent.worksheet;
                const wDataSources = await sourceWorksheet.getDataSourcesAsync();
                if (wDataSources && wDataSources.length > 0) {
                  const targetDsName = wDataSources[0].name;
                  setSelectedDatasource(targetDsName);
                }

                const dataTable = marks.data[0];
                const columns = dataTable.columns;
                const firstRow = dataTable.data[0];

                const selectionInfo = columns.map((col, idx) => {
                  return `${col.fieldName}='${firstRow[idx].formattedValue}'`;
                }).join(", ");

                setSelectedMarksContext(selectionInfo);
              } catch (error) {}
            });
            unregisterHandlers.push(unregister);
          }

          const dsList = Array.from(dsNamesSet);
          setContextDatasources(dsList);

          if (dsList.length > 0) {
            setSelectedDatasource(dsList[0]);
          }

          if (dsList.length > 0) {
            setChatHistory([{
              role: 'assistant',
              message: `서버 연결이 완료되었습니다.\n상단의 데이터 원본을 확인하시고, 차트를 클릭하거나 궁금한 점을 질문해 주세요.`,
              steps: [], isStreaming: false
            }]);
          } else {
            setChatHistory([{
              role: 'assistant',
              message: `서버 연결이 완료되었습니다.\n현재 대시보드에서 인식된 데이터 원본이 없습니다.`,
              steps: [], isStreaming: false
            }]);
          }

        } catch (err) {
          setChatHistory([{
            role: 'assistant',
            message: `데이터 원본을 불러오는 중 오류가 발생했습니다.`,
            steps: [], isStreaming: false
          }]);
        }

        setIsInitialized(true);

        return () => {
          unregisterHandlers.forEach(unregister => unregister());
        };
      }).catch((error) => {
        setChatHistory([{
          role: 'assistant',
          message: `초기화에 실패했습니다.`,
          steps: [], isStreaming: false
        }]);
      });
    } else {
      setChatHistory([{
        role: 'assistant',
        message: 'Tableau 환경이 아닙니다. 로컬 테스트 모드로 연결되었습니다.',
        steps: [], isStreaming: false
      }]);
      setIsInitialized(true);
    }
  }, []);

  const handleSendMessage = async (overrideText) => {
    const messageText = (typeof overrideText === 'string' ? overrideText : userInput).trim();
    if (!messageText || isLoading) return;

    const newMsg = { role: 'user', message: messageText };

    const removeJsonRegex = new RegExp("`{1,3}json\\s*[\\s\\S]*?\\s*`{1,3}", "g");

    const historyToSend = chatHistory
      .filter(msg => msg.role !== 'assistant' || (!msg.message.includes('서버 연결') && !msg.message.includes('Tableau 환경이 아닙니다')))
      .slice(-6)
      .map(msg => ({
        role: msg.role,
        content: msg.message.replace(removeJsonRegex, '[이전 답변에 차트가 생성되어 제공됨]')
      }));

    setChatHistory(prev => [...prev, newMsg, { role: 'assistant', message: '', steps: [], isStreaming: true }]);
    setUserInput("");
    setIsLoading(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const response = await fetch(`${BACKEND_URL}/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          session_id: sessionId,
          message: messageText,
          history: historyToSend,
          context_datasources: selectedDatasource ? [selectedDatasource] : contextDatasources,
          selected_marks_context: selectedMarksContext,
          provider: selectedProvider
        }),
      });

      if (response.status === 401) {
        // 세션이 만료됐거나 로그인 전이면 로그인 화면으로 돌아간다
        resumeOrStartSession();
        throw new Error('로그인이 필요합니다. 다시 로그인해 주세요.');
      }
      if (!response.ok) throw new Error('서버 응답 오류');

      const reader = response.body.getReader();
      const decoder = new TextDecoder("utf-8");
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop();

        for (const part of parts) {
          if (part.startsWith('data: ')) {
            try {
              const data = JSON.parse(part.substring(6));

              setChatHistory(prev => {
                const newHistory = [...prev];
                const lastIdx = newHistory.length - 1;

                if (data.type === 'step') {
                  newHistory[lastIdx] = {
                    ...newHistory[lastIdx],
                    steps: [...(newHistory[lastIdx].steps || []), { content: data.content, debug: data.debug ?? null }]
                  };
                } else if (data.type === 'answer_chunk') {
                  // 받은 조각을 바로 이어 붙인다
                  newHistory[lastIdx] = {
                    ...newHistory[lastIdx],
                    message: (newHistory[lastIdx].message || '') + data.content
                  };
                } else if (data.type === 'answer' || data.type === 'error') {
                  newHistory[lastIdx] = {
                    ...newHistory[lastIdx],
                    message: data.content,
                    isStreaming: false
                  };
                }
                return newHistory;
              });
            } catch (e) {}
          }
        }
      }
    } catch (error) {
      const wasCancelled = error && error.name === 'AbortError';
      setChatHistory(prev => {
        const newHistory = [...prev];
        const lastIdx = newHistory.length - 1;
        newHistory[lastIdx] = {
          ...newHistory[lastIdx],
          message: wasCancelled ? '요청을 취소했습니다.' : '죄송합니다. 서버와 통신 중 오류가 발생했습니다.',
          isStreaming: false
        };
        return newHistory;
      });
    } finally {
      setIsLoading(false);
      abortControllerRef.current = null;
    }
  };

  const handleCancelMessage = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const styles = {
    container: {
      fontFamily: '"Pretendard", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      fontSize: '15px',
      color: isDarkMode ? '#E5E7EB' : '#1F2937',
      background: isDarkMode ? 'linear-gradient(to bottom right, #111827, #0B0F19)' : 'linear-gradient(to bottom right, #FFFFFF, #F8FAFC)',
      height: '100vh',
      display: 'flex',
      flexDirection: 'column',
      boxSizing: 'border-box',
      border: isDarkMode ? '1px solid #1F2937' : '1px solid #E5E7EB',
      position: 'relative'
    },
    brandStrip: {
      height: '5px', width: '100%',
      background: 'linear-gradient(90deg, #4E79A7, #F28E2B, #E15759, #76B7B2, #59A14F, #B07AA1)',
      flexShrink: 0
    },
    topBar: {
      padding: '14px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center',
      zIndex: 10,
      borderBottom: isDarkMode ? '1px solid rgba(55, 65, 81, 0.6)' : '1px solid rgba(229, 231, 235, 0.5)',
      backgroundColor: isDarkMode ? 'rgba(17, 24, 39, 0.7)' : 'rgba(255, 255, 255, 0.6)',
      backdropFilter: 'blur(12px)', flexShrink: 0
    },
    logoContainer: {
      width: '30px', height: '30px', borderRadius: '9px',
      background: 'linear-gradient(135deg, #6366F1, #8B5CF6)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      boxShadow: '0 2px 4px rgba(99, 102, 241, 0.2)'
    },
    mainTitle: { fontSize: '16px', fontWeight: '800', color: isDarkMode ? '#F9FAFB' : '#111827', margin: 0, letterSpacing: '-0.5px' },
    iconButton: {
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      width: '32px', height: '32px', borderRadius: '50%',
      border: isDarkMode ? '1px solid #374151' : '1px solid #E5E7EB',
      backgroundColor: isDarkMode ? '#1F2937' : '#FFFFFF',
      color: isDarkMode ? '#D1D5DB' : '#6B7280',
      cursor: 'pointer', marginLeft: '8px', transition: 'all 0.2s ease'
    },
    selectorDropdown: {
      display: 'flex', alignItems: 'center', gap: '8px',
      backgroundColor: isDarkMode ? '#1F2937' : '#F9FAFB',
      padding: '8px 14px', borderRadius: '10px',
      boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
      border: isDarkMode ? '1px solid #374151' : '1px solid #E5E7EB',
      color: isDarkMode ? '#A5B4FC' : '#4F46E5',
      fontWeight: '600', fontSize: '13px', cursor: 'pointer'
    },
    statusDot: { width: '8px', height: '8px', borderRadius: '50%', backgroundColor: isInitialized ? '#10B981' : '#D1D5DB', marginRight: '8px' },
    selectionBadgeContainer: {
      display: 'flex', alignItems: 'center',
      borderTop: isDarkMode ? '1px solid #374151' : '1px solid #F3F4F6',
      paddingTop: '12px', marginTop: '4px',
      fontSize: '12px', color: isDarkMode ? '#9CA3AF' : '#6B7280'
    },
    selectionBadge: {
      backgroundColor: isDarkMode ? '#312E81' : '#EEF2FF',
      color: isDarkMode ? '#C7D2FE' : '#4F46E5',
      padding: '4px 10px', borderRadius: '12px', fontWeight: '600', marginLeft: '8px'
    },
    chatContainerWrapper: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', overflowY: 'auto', overflowX: 'hidden', padding: '0 20px' },
    chatWindow: { width: '100%', maxWidth: '800px', display: 'flex', flexDirection: 'column', gap: '28px', paddingTop: '20px' },
    messageRowAssistant: { display: 'flex', gap: '14px', alignItems: 'flex-start' },
    messageRowUser: { display: 'flex', justifyContent: 'flex-end', width: '100%' },
    assistantAvatar: {
      minWidth: '30px', height: '30px', borderRadius: '8px',
      background: 'linear-gradient(135deg, #6366F1, #8B5CF6)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#FFFFFF'
    },
    messageAssistantCard: { flex: 1, minWidth: 0, paddingTop: '2px' },
    messageAssistantContent: { flex: 1, minWidth: 0, color: isDarkMode ? '#D1D5DB' : '#374151', marginTop: '4px', fontVariantNumeric: 'tabular-nums' },
    messageUserBubble: {
      background: isDarkMode ? 'linear-gradient(135deg, #374151, #2D3748)' : 'linear-gradient(135deg, #F3F4F6, #E9EBF0)',
      color: isDarkMode ? '#F9FAFB' : '#111827', padding: '10px 16px', borderRadius: '20px',
      maxWidth: '85%', lineHeight: '1.6', fontVariantNumeric: 'tabular-nums', fontSize: '14px'
    },
    inputWrapper: {
      width: 'calc(100% - 32px)', maxWidth: '800px', margin: '0 auto 16px',
      backgroundColor: isDarkMode ? '#1F2937' : '#FFFFFF', borderRadius: '20px',
      boxShadow: isDarkMode ? '0 8px 30px rgba(0, 0, 0, 0.3)' : '0 8px 30px rgba(0, 0, 0, 0.08)',
      border: isDarkMode ? '1px solid #374151' : '1px solid #E5E7EB',
      display: 'flex', flexDirection: 'column', flexShrink: 0, padding: '10px 14px', boxSizing: 'border-box'
    },
    inputRow: { display: 'flex', alignItems: 'center' },
    inputField: { flex: 1, padding: '8px', border: 'none', backgroundColor: 'transparent', outline: 'none', fontSize: '14px', color: isDarkMode ? '#F3F4F6' : '#1F2937', lineHeight: '1.5' },
    sendButton: {
      display: 'flex', alignItems: 'center', justifyContent: 'center', width: '34px', height: '34px',
      backgroundColor: isLoading || !userInput.trim() ? (isDarkMode ? '#374151' : '#F3F4F6') : '#6366F1',
      color: isLoading || !userInput.trim() ? (isDarkMode ? '#6B7280' : '#9CA3AF') : '#FFFFFF',
      border: 'none', borderRadius: '50%', cursor: isLoading || !userInput.trim() ? 'default' : 'pointer', transition: 'all 0.2s ease'
    },
    cancelButton: {
      display: 'flex', alignItems: 'center', justifyContent: 'center', width: '34px', height: '34px',
      backgroundColor: isDarkMode ? '#7F1D1D' : '#FEE2E2', color: isDarkMode ? '#FCA5A5' : '#DC2626',
      border: 'none', borderRadius: '50%', cursor: 'pointer', marginRight: '8px', transition: 'all 0.2s ease'
    }
  };

  // 세션이 준비되기 전에는 채팅 대신 로그인 화면을 보여준다
  if (sessionStatus !== 'ready') {
    return (
      <div style={styles.container}>
        <div style={styles.brandStrip}></div>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '32px', textAlign: 'center', gap: '16px' }}>
          <div style={{ width: '56px', height: '56px', borderRadius: '50%', background: isDarkMode ? 'linear-gradient(135deg, #312E81, #4338CA)' : 'linear-gradient(135deg, #E0E7FF, #C7D2FE)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <SparkleIcon style={{ margin: 0, width: '28px', height: '28px', stroke: isDarkMode ? '#C7D2FE' : '#4F46E5' }} />
          </div>

          {sessionStatus === 'bootstrapping' && (
            <p style={{ fontSize: '14px', color: isDarkMode ? '#9CA3AF' : '#6B7280' }}>연결을 준비하는 중입니다...</p>
          )}

          {sessionStatus === 'auth_required' && (
            <>
              <h2 style={{ fontSize: '18px', fontWeight: '700', color: isDarkMode ? '#F9FAFB' : '#111827', margin: 0 }}>
                Tableau 계정으로 로그인이 필요합니다
              </h2>
              <p style={{ fontSize: '13px', color: isDarkMode ? '#9CA3AF' : '#6B7280', maxWidth: '320px' }}>
                본인의 Tableau 권한으로 데이터에 접근하기 위해 로그인이 필요합니다. 아래 버튼을 누르면 새 창이 열립니다.
              </p>
              <button
                onClick={handleStartLogin}
                style={{ padding: '10px 20px', borderRadius: '10px', border: 'none', backgroundColor: '#6366F1', color: '#FFFFFF', fontSize: '13.5px', fontWeight: '600', cursor: 'pointer' }}
              >
                Tableau 계정으로 로그인
              </button>
              {isPolling && (
                <p style={{ fontSize: '12px', color: isDarkMode ? '#6B7280' : '#9CA3AF' }}>로그인 완료를 기다리는 중...</p>
              )}
            </>
          )}

          {sessionStatus === 'error' && (
            <>
              <h2 style={{ fontSize: '18px', fontWeight: '700', color: isDarkMode ? '#F9FAFB' : '#111827', margin: 0 }}>
                연결에 실패했습니다
              </h2>
              <p style={{ fontSize: '12.5px', color: isDarkMode ? '#FCA5A5' : '#DC2626', maxWidth: '340px', wordBreak: 'break-word' }}>
                {sessionError || '알 수 없는 오류가 발생했습니다.'}
              </p>
              <button
                onClick={startSession}
                style={{ padding: '10px 20px', borderRadius: '10px', border: 'none', backgroundColor: '#6366F1', color: '#FFFFFF', fontSize: '13.5px', fontWeight: '600', cursor: 'pointer' }}
              >
                다시 시도
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div style={styles.container} className="app-container">
      <style>
        {`
          @keyframes pulseText {
            0%, 100% { opacity: 0.5; }
            50% { opacity: 1; }
          }
          .streaming-active {
            animation: pulseText 2s cubic-bezier(0.4, 0, 0.6, 1) infinite;
          }
          @keyframes chartEnter {
            from { opacity: 0; transform: scale(0.97); }
            to { opacity: 1; transform: scale(1); }
          }
          .chart-enter {
            animation: chartEnter 0.25s ease-out;
          }
          @keyframes skeletonPulse {
            0%, 100% { opacity: 0.6; }
            50% { opacity: 1; }
          }
          .skeleton-block {
            animation: skeletonPulse 1.4s ease-in-out infinite;
          }
          @media (max-width: 640px) {
            .suggestion-grid { grid-template-columns: 1fr !important; }
            .chart-grid-2 { grid-template-columns: 1fr !important; }
          }
          @media print {
            .no-print { display: none !important; }
            /* 인쇄할 때는 스크롤 영역을 펼쳐 전체 대화가 여러 페이지로 나오게 한다 */
            .app-container {
              height: auto !important;
              overflow: visible !important;
              border: none !important;
            }
            .chat-scroll-area {
              flex: none !important;
              height: auto !important;
              max-height: none !important;
              overflow: visible !important;
            }
            /* 카드가 페이지 경계에서 잘리지 않게 한다 */
            .print-avoid-break {
              page-break-inside: avoid;
              break-inside: avoid;
            }
          }
        `}
      </style>
      <div style={styles.brandStrip} className="no-print"></div>
      <header style={styles.topBar} className="no-print">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <div style={styles.logoContainer}>
            <SparkleIcon style={{ margin: 0, stroke: '#FFFFFF', width: '16px', height: '16px' }} />
          </div>
          <h1 style={styles.mainTitle}>Tableau AI Assistant</h1>
        </div>

        <div style={{ display: 'flex', alignItems: 'center' }}>
          <div style={styles.statusDot} title={isInitialized ? "연결됨" : "연결 중"} />
          <CustomDropdown
            value={selectedDatasource}
            onChange={setSelectedDatasource}
            options={contextDatasources.map(ds => ({ value: ds, label: ds }))}
            icon={<DatabaseIcon />}
            isDark={isDarkMode}
            disabled={isLoading}
            accentColor={isDarkMode ? '#A5B4FC' : '#4F46E5'}
            pillStyle={styles.selectorDropdown}
            textStyle={{ color: isDarkMode ? '#A5B4FC' : '#4F46E5', fontSize: '13px', fontWeight: '600' }}
            emptyLabel="데이터 없음"
          />
          <button onClick={handlePrint} style={styles.iconButton} title="대화 인쇄/내보내기" aria-label="대화 인쇄/내보내기">
            <PrinterIcon />
          </button>
          <SettingsMenu
            isDark={isDarkMode}
            selectedProvider={selectedProvider}
            onChangeProvider={setSelectedProvider}
            isDarkMode={isDarkMode}
            onToggleDark={() => setIsDarkMode(!isDarkMode)}
            isLoading={isLoading}
            buttonStyle={styles.iconButton}
          />
        </div>
      </header>

      <main style={styles.chatContainerWrapper} className="chat-scroll-area" ref={chatScrollRef} onScroll={handleChatScroll}>
        <div style={styles.chatWindow}>

              {chatHistory.length === 1 && (
                <div style={{ textAlign: 'center', marginTop: '6vh', marginBottom: '32px' }}>
                  <div style={{ width: '56px', height: '56px', borderRadius: '50%', background: isDarkMode ? 'linear-gradient(135deg, #312E81, #4338CA)' : 'linear-gradient(135deg, #E0E7FF, #C7D2FE)', margin: '0 auto 20px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <SparkleIcon style={{ margin: 0, width: '28px', height: '28px', stroke: isDarkMode ? '#C7D2FE' : '#4F46E5' }} />
                  </div>
                  <h1 style={{ fontSize: '22px', fontWeight: '700', color: isDarkMode ? '#F9FAFB' : '#111827', marginBottom: '10px', letterSpacing: '-0.5px' }}>
                    무엇을 분석해 드릴까요?
                  </h1>
                  <p style={{ fontSize: '14px', color: isDarkMode ? '#9CA3AF' : '#6B7280', marginBottom: '22px' }}>
                    데이터에 대해 궁금한 점을 자연스럽게 물어보세요.
                  </p>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '8px', maxWidth: '340px', margin: '0 auto' }} className="suggestion-grid">
                    {[
                      '해당 값이 증가한 원인 분석해줘',
                      '전월 대비 변화 원인을 분석해줘',
                      '이 항목이 가장 낮은 이유가 뭐야?',
                      '해당 월 이후 값을 예측해줘'
                    ].map((prompt, i) => (
                      <button
                        key={i}
                        onClick={() => handleSendMessage(prompt)}
                        style={{
                          width: '100%', boxSizing: 'border-box', padding: '10px 14px', borderRadius: '12px',
                          border: `1px solid ${isDarkMode ? '#374151' : '#E5E7EB'}`,
                          backgroundColor: isDarkMode ? '#1F2937' : '#FFFFFF',
                          color: isDarkMode ? '#D1D5DB' : '#4B5563',
                          fontSize: '12.5px', fontWeight: '500', textAlign: 'left', lineHeight: '1.4',
                          cursor: 'pointer', transition: 'all 0.15s ease'
                        }}
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {chatHistory.map((chat, index) => (
                <div key={index} className="print-avoid-break" style={chat.role === 'assistant' ? styles.messageRowAssistant : styles.messageRowUser}>
                  {chat.role === 'assistant' ? (
                    <>
                      <div style={styles.assistantAvatar}>
                        <SparkleIcon style={{ margin: 0, width: '14px', height: '14px', stroke: '#FFFFFF' }} />
                      </div>
                      <div style={styles.messageAssistantCard}>
                        <ProcessLog steps={chat.steps} isStreaming={chat.isStreaming} isDark={isDarkMode} />
                        {chat.message && (
                          <div style={styles.messageAssistantContent}>
                            <MessageRenderer
                              message={chat.message}
                              isDark={isDarkMode}
                              isStreaming={chat.isStreaming}
                              isLatest={index === chatHistory.length - 1}
                              onSuggestionClick={(text) => handleSendMessage(text)}
                            />
                          </div>
                        )}
                      </div>
                    </>
                  ) : (
                    <div style={styles.messageUserBubble}>
                      {chat.message}
                    </div>
                  )}
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>
          </main>

          <div style={styles.inputWrapper} className="no-print">
            <div style={styles.inputRow}>
              <SparkleIcon />
              <input
                type="text"
                value={userInput}
                onChange={(e) => setUserInput(e.target.value)}
                onKeyPress={(e) => e.key === 'Enter' && handleSendMessage()}
                placeholder="데이터 분석 명령을 입력하세요..."
                style={styles.inputField}
                disabled={isLoading}
              />
              {isLoading && (
                <button onClick={handleCancelMessage} style={styles.cancelButton} title="분석 중단" aria-label="분석 중단">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="6" y="6" width="12" height="12" rx="2"></rect>
                  </svg>
                </button>
              )}
              <button onClick={handleSendMessage} style={styles.sendButton} disabled={isLoading || !userInput.trim()}>
                <SendIcon />
              </button>
            </div>

            {selectedMarksContext && (
              <div style={styles.selectionBadgeContainer}>
                <span style={{ display: 'flex', alignItems: 'center' }}>
                  <TargetIcon />
                  <span style={{ marginLeft: '4px' }}>선택된 필터:</span>
                </span>
                <span style={styles.selectionBadge}>{selectedMarksContext}</span>
              </div>
            )}
          </div>
    </div>
  );
}

export default App;