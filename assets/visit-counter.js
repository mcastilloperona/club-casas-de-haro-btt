// Compatibility for older cached pages. Metrics have been retired.
// Remove only the retired visit-counter marker; preserve member sessions.
(() => {
  try { localStorage.removeItem('cdh_visit_session_v1'); } catch { /* Storage may be disabled. */ }
  document.getElementById('cdhVisitCounter')?.remove();
})();
