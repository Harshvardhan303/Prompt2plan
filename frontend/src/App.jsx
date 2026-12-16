import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { Route, Routes, useLocation, useNavigate } from "react-router-dom";
import Layout from "./components/Layout";
import AuthGate from "./components/AuthGate";
import GoalBuilder from "./components/GoalBuilder";
import AssessmentModal from "./components/AssessmentModal";
import OverviewPage from "./pages/OverviewPage";

const PlansPage = lazy(() => import("./pages/PlansPage"));
const MemoryPage = lazy(() => import("./pages/MemoryPage"));
const ProgressPage = lazy(() => import("./pages/ProgressPage"));
const SettingsPage = lazy(() => import("./pages/SettingsPage"));
import { api } from "./services/api";
import { storage } from "./services/storage";
import { isSupabaseAuthEnabled, supabase } from "./services/supabaseClient";
import { computeLocalMemoryStats, createLocalTopicIfMissing } from "./services/memoryClient";

export default function App() {
  const navigate = useNavigate();
  const location = useLocation();
  const [plans, setPlans] = useState(() => storage.getPlans());
  const [activePlanId, setActivePlanId] = useState(() => storage.getActivePlanId());
  const [topics, setTopics] = useState(() => storage.getTopics());
  const [attempts, setAttempts] = useState(() => storage.getAttempts());
  const [assessments, setAssessments] = useState(() => storage.getAssessments());
  const [assessmentAttempts, setAssessmentAttempts] = useState(() => storage.getAssessmentAttempts());

  // Plan-scoped queue & active modal state (never shared globally across plans)
  const [queueByPlan, setQueueByPlan] = useState({});
  const [activeModalAssessmentId, setActiveModalAssessmentId] = useState(null);
  const [activeRevisionTopic, setActiveRevisionTopic] = useState(null);
  const [completionPrompt, setCompletionPrompt] = useState(null);

  const [settings, setSettings] = useState(() => storage.getSettings());
  const [showBuilder, setShowBuilder] = useState(false);
  const [replanning, setReplanning] = useState(false);
  const [replanNotice, setReplanNotice] = useState("");

  const [authReady, setAuthReady] = useState(!isSupabaseAuthEnabled);
  const [session, setSession] = useState(null);
  const [recoveryMode, setRecoveryMode] = useState(false);

  useEffect(() => {
    const theme = settings.theme === "light" ? "light" : "bioforge";
    document.documentElement.setAttribute("data-theme", theme);
  }, [settings.theme]);

  useEffect(() => {
    if (!supabase) return;
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data?.session || null);
      setAuthReady(true);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === "PASSWORD_RECOVERY") {
        setRecoveryMode(true);
      } else if (event === "SIGNED_OUT") {
        setRecoveryMode(false);
      }
      setSession(nextSession || null);
      setAuthReady(true);
    });
    return () => {
      mounted = false;
      listener?.subscription?.unsubscribe();
    };
  }, []);

  // Safely migrate any pre-auth localStorage data, then load user plans from Supabase/backend
  useEffect(() => {
    if (isSupabaseAuthEnabled && !session) return;
    let cancelled = false;

    async function syncAndLoadPlans() {
      if (isSupabaseAuthEnabled && session?.user?.id) {
        const localPlans = storage.getPlans();
        if (localPlans.length > 0) {
          try {
            await api.migrateLocalData({
              plans: localPlans,
              topics: storage.getTopics(),
              attempts: storage.getAttempts(),
              assessments: storage.getAssessments(),
              assessmentAttempts: storage.getAssessmentAttempts()
            });
          } catch {
            // Preserve localStorage untouched if migration fails so no data is lost
            return;
          }
        }
      }

      if (cancelled) return;
      try {
        const res = await api.getPlans();
        if (cancelled || !Array.isArray(res.plans)) return;
        if (isSupabaseAuthEnabled || res.plans.length > 0) {
          setPlans(res.plans);
          storage.savePlans(res.plans);
          if (res.plans.length > 0) {
            setActivePlanId(prev => {
              const exists = res.plans.some(p => p.id === prev);
              const nextId = exists ? prev : res.plans[0].id;
              storage.setActivePlanId(nextId);
              return nextId;
            });
          } else {
            setActivePlanId(null);
            storage.setActivePlanId(null);
            setTopics([]);
            storage.saveTopics([]);
            setAttempts([]);
            storage.saveAttempts([]);
            setAssessments([]);
            storage.saveAssessments([]);
            setAssessmentAttempts([]);
            storage.saveAssessmentAttempts([]);
          }
        }
      } catch {
        // Keep existing local state on transient network errors
      }
    }

    syncAndLoadPlans();
    return () => {
      cancelled = true;
    };
  }, [session?.user?.id]);

  const activePlanRecord = useMemo(
    () => plans.find(p => p.id === activePlanId) || plans[0] || null,
    [plans, activePlanId]
  );

  // Sync memory + assessments + attempts for the active plan from backend
  useEffect(() => {
    if (!activePlanRecord?.id) return;
    if (isSupabaseAuthEnabled && !session) return;

    api.getPlanMemory(activePlanRecord.id)
      .then(res => {
        if (Array.isArray(res.topics) && res.topics.length > 0) {
          setTopics(prev => {
            const byId = new Map(prev.map(t => [t.topicId, t]));
            for (const t of res.topics) byId.set(t.topicId, t);
            const merged = Array.from(byId.values());
            storage.saveTopics(merged);
            return merged;
          });
        }
        if (Array.isArray(res.attempts) && res.attempts.length > 0) {
          setAttempts(prev => {
            const byId = new Map(prev.map(a => [a.attemptId, a]));
            for (const a of res.attempts) byId.set(a.attemptId, a);
            const merged = Array.from(byId.values());
            storage.saveAttempts(merged);
            return merged;
          });
        }
      })
      .catch(() => {});

    api.getPlanAssessments(activePlanRecord.id)
      .then(res => {
        if (Array.isArray(res.assessments) && res.assessments.length > 0) {
          setAssessments(prev => {
            const byId = new Map(prev.map(a => [a.assessmentId, a]));
            for (const a of res.assessments) byId.set(a.assessmentId, a);
            const merged = Array.from(byId.values());
            storage.saveAssessments(merged);
            return merged;
          });
        }
        if (Array.isArray(res.attempts) && res.attempts.length > 0) {
          setAssessmentAttempts(prev => {
            const byId = new Map(prev.map(a => [a.attemptId, a]));
            for (const a of res.attempts) byId.set(a.attemptId, a);
            const merged = Array.from(byId.values());
            storage.saveAssessmentAttempts(merged);
            return merged;
          });
        }
      })
      .catch(() => {});
  }, [activePlanRecord?.id]);

  const planTopics = useMemo(
    () => (activePlanRecord ? topics.filter(t => t.planId === activePlanRecord.id) : []),
    [topics, activePlanRecord]
  );

  const planAttempts = useMemo(
    () => (activePlanRecord ? attempts.filter(a => a.planId === activePlanRecord.id) : []),
    [attempts, activePlanRecord]
  );

  const planAssessments = useMemo(
    () => (activePlanRecord ? assessments.filter(a => a.planId === activePlanRecord.id) : []),
    [assessments, activePlanRecord]
  );

  const planAssessmentAttempts = useMemo(
    () =>
      activePlanRecord
        ? assessmentAttempts.filter(a => a.planId === activePlanRecord.id)
        : [],
    [assessmentAttempts, activePlanRecord]
  );

  const memoryStats = useMemo(
    () => computeLocalMemoryStats(planTopics, planAttempts),
    [planTopics, planAttempts]
  );

  const activeAssessment = useMemo(() => {
    if (!activeModalAssessmentId || !activePlanRecord) return null;
    return (
      assessments.find(
        a => a.assessmentId === activeModalAssessmentId && a.planId === activePlanRecord.id
      ) || null
    );
  }, [assessments, activeModalAssessmentId, activePlanRecord]);

  const activeQueueIds = activePlanRecord ? queueByPlan[activePlanRecord.id] || [] : [];
  const queuedAssessmentObjects = useMemo(
    () =>
      activeQueueIds
        .map(id => planAssessments.find(a => a.assessmentId === id && a.status !== "completed"))
        .filter(Boolean),
    [activeQueueIds, planAssessments]
  );

  function savePlansState(nextPlans, nextActiveId = activePlanId) {
    setPlans(nextPlans);
    storage.savePlans(nextPlans);
    if (nextActiveId !== undefined) {
      setActivePlanId(nextActiveId);
      storage.setActivePlanId(nextActiveId);
    }
  }

  function handleOpenNewGoal() {
    setCompletionPrompt(null);
    setActiveModalAssessmentId(null);
    setActiveRevisionTopic(null);
    setShowBuilder(true);
  }

  function handleSelectPlan(id) {
    setCompletionPrompt(null);
    setActiveModalAssessmentId(null);
    setActiveRevisionTopic(null);
    setActivePlanId(id);
    storage.setActivePlanId(id);
  }

  function handlePlanCreated(res) {
    const newRecord = {
      id: res.planId,
      constraints: res.constraints,
      plan: res.plan,
      metrics: res.metrics || res.plan?.metrics || null,
      feasibility: res.feasibility,
      mode: res.mode,
      status: "active",
      createdAt: res.plan.createdAt,
      updatedAt: res.plan.updatedAt
    };
    const nextPlans = [newRecord, ...plans];
    setCompletionPrompt(null);
    setActiveModalAssessmentId(null);
    setActiveRevisionTopic(null);
    savePlansState(nextPlans, newRecord.id);
    setShowBuilder(false);
    navigate("/plans");
  }

  function handleAssessmentUpdated(updatedAssessment) {
    setAssessments(prev => {
      const exists = prev.some(a => a.assessmentId === updatedAssessment.assessmentId);
      const next = exists
        ? prev.map(a => (a.assessmentId === updatedAssessment.assessmentId ? updatedAssessment : a))
        : [...prev, updatedAssessment];
      storage.saveAssessments(next);
      return next;
    });
  }

  function handleAssessmentCompleted(res) {
    if (res.assessment) {
      handleAssessmentUpdated(res.assessment);
    }
    if (res.attempt) {
      setAssessmentAttempts(prev => {
        const exists = prev.some(a => a.attemptId === res.attempt.attemptId);
        const next = exists ? prev : [...prev, res.attempt];
        storage.saveAssessmentAttempts(next);
        return next;
      });
    }
    if (Array.isArray(res.updatedTopics) && res.updatedTopics.length > 0) {
      setTopics(prev => {
        const byId = new Map(prev.map(t => [t.topicId, t]));
        for (const t of res.updatedTopics) byId.set(t.topicId, t);
        const next = Array.from(byId.values());
        storage.saveTopics(next);
        return next;
      });
    }
    if (Array.isArray(res.memoryAttempts) && res.memoryAttempts.length > 0) {
      setAttempts(prev => {
        const byId = new Map(prev.map(a => [a.attemptId, a]));
        for (const a of res.memoryAttempts) byId.set(a.attemptId, a);
        const next = Array.from(byId.values());
        storage.saveAttempts(next);
        return next;
      });
    }
  }

  async function handleToggleTaskStatus(taskId, nextStatus) {
    if (!activePlanRecord) return;
    const planId = activePlanRecord.id;
    let completedTask = null;
    let updatedPlanRecord = null;

    const nextPlans = plans.map(rec => {
      if (rec.id !== planId) return rec;
      const updatedMilestones = (rec.plan.milestones || []).map(m => ({
        ...m,
        tasks: (m.tasks || []).map(t => {
          if (t.id !== taskId) return t;
          const updated = { ...t, status: nextStatus };
          if (nextStatus === "completed") completedTask = updated;
          return updated;
        })
      }));
      updatedPlanRecord = {
        ...rec,
        plan: { ...rec.plan, milestones: updatedMilestones },
        updatedAt: new Date().toISOString()
      };
      return updatedPlanRecord;
    });

    savePlansState(nextPlans);
    api.updateTaskStatus(taskId, nextStatus, planId).catch(() => {});

    // Auto-create topic record when a learning/practice task is completed
    if (completedTask && ["learning", "practice"].includes(completedTask.category)) {
      const topicName = completedTask.topics?.[0] || completedTask.title;
      const localRes = createLocalTopicIfMissing(topics, {
        planId,
        topicName,
        sourceTaskId: completedTask.id
      });
      if (localRes.created) {
        setTopics(localRes.topics);
        storage.saveTopics(localRes.topics);
        api.createTopic({
          planId,
          topicName,
          sourceTaskId: completedTask.id
        }).then(serverRes => {
          if (serverRes?.topic) {
            setTopics(prev => {
              const merged = prev.map(t => (t.sourceTaskId === completedTask.id ? serverRes.topic : t));
              storage.saveTopics(merged);
              return merged;
            });
          }
        }).catch(() => {});
      }
    }

    // Queue eligible Task -> Chapter -> Module assessments WITHOUT forcing modal open
    if (nextStatus === "completed" && updatedPlanRecord && completedTask) {
      try {
        const triggerRes = await api.triggerAssessments({
          planId,
          completedTaskId: taskId,
          plan: updatedPlanRecord.plan,
          constraints: updatedPlanRecord.constraints
        });

        const eligible = triggerRes.eligibleAssessments || [];
        if (eligible.length > 0) {
          setAssessments(prev => {
            const byId = new Map(prev.map(a => [a.assessmentId, a]));
            for (const a of eligible) {
              if (!byId.has(a.assessmentId)) byId.set(a.assessmentId, a);
            }
            const next = Array.from(byId.values());
            storage.saveAssessments(next);
            return next;
          });

          const eligibleIds = eligible.map(a => a.assessmentId);
          setQueueByPlan(prev => {
            const existing = prev[planId] || [];
            const merged = [...existing];
            for (const id of eligibleIds) {
              if (id !== activeModalAssessmentId && !merged.includes(id)) {
                merged.push(id);
              }
            }
            return { ...prev, [planId]: merged };
          });

          // Only show optional prompt if user is not already taking an assessment
          if (!activeModalAssessmentId) {
            setCompletionPrompt({
              planId,
              taskTitle: completedTask.title,
              assessments: eligible
            });
          }
        }
      } catch {
        // Keep task marked completed even if assessment trigger request fails
      }
    }
  }

  function handleTakeTestNow() {
    if (!completionPrompt || !activePlanRecord) return;
    const planId = completionPrompt.planId;
    const [first, ...rest] = completionPrompt.assessments;
    setCompletionPrompt(null);
    if (!first) return;
    setQueueByPlan(prev => ({
      ...prev,
      [planId]: rest.map(a => a.assessmentId)
    }));
    setActiveModalAssessmentId(first.assessmentId);
  }

  function handleDoThisLater() {
    setCompletionPrompt(null);
  }

  function handleAdvanceQueue() {
    if (activeRevisionTopic) {
      setActiveRevisionTopic(null);
      return;
    }
    if (!activePlanRecord) {
      setActiveModalAssessmentId(null);
      return;
    }
    const planId = activePlanRecord.id;
    const q = queueByPlan[planId] || [];
    if (q.length > 0) {
      const [nextId, ...rest] = q;
      setQueueByPlan(prev => ({ ...prev, [planId]: rest }));
      setActiveModalAssessmentId(nextId);
    } else {
      setActiveModalAssessmentId(null);
    }
  }

  function handlePauseAndClose() {
    setActiveRevisionTopic(null);
    setActiveModalAssessmentId(null);
  }

  function handleRevisionCompleted(res) {
    if (res?.topic) handleTopicUpdated(res.topic);
    if (res?.attempt) handleAttemptRecorded(res.attempt);
  }

  async function handleOpenAssessment(assessment) {
    if (!assessment) return;
    setCompletionPrompt(null);
    if (activeModalAssessmentId && activeModalAssessmentId !== assessment.assessmentId) {
      const planId = assessment.planId;
      setQueueByPlan(prev => {
        const q = prev[planId] || [];
        return q.includes(assessment.assessmentId)
          ? prev
          : { ...prev, [planId]: [...q, assessment.assessmentId] };
      });
      return;
    }

    let target = assessment;
    if (assessment.status === "completed") {
      try {
        const res = await api.retakeAssessment(assessment.assessmentId);
        target = res.assessment;
        handleAssessmentUpdated(target);
      } catch {
        // Fallback to existing assessment
      }
    }

    setQueueByPlan(prev => ({
      ...prev,
      [target.planId]: (prev[target.planId] || []).filter(id => id !== target.assessmentId)
    }));
    setActiveModalAssessmentId(target.assessmentId);
  }

  async function handleReplan(record) {
    if (!record) return;
    setReplanning(true);
    setReplanNotice("");
    try {
      const res = await api.replan({
        planId: record.id,
        constraints: record.constraints,
        currentPlan: record.plan,
        dueRevisions: memoryStats.dueToday,
        currentDayIndex: settings.currentDayIndex || 1,
        useDemo: settings.useDemoMode
      });

      const nextPlans = plans.map(p =>
        p.id === record.id
          ? {
              ...p,
              plan: res.plan,
              feasibility: res.feasibility,
              mode: res.mode,
              updatedAt: new Date().toISOString()
            }
          : p
      );
      savePlansState(nextPlans);
      setReplanNotice(
        `${res.changeSummary}${res.feasibility && !res.feasibility.feasible ? ` (Note: ${res.feasibility.reason})` : ""}`
      );
    } catch (err) {
      setReplanNotice(`Replan failed: ${err.message}`);
    } finally {
      setReplanning(false);
    }
  }

  function handleTopicUpdated(updatedTopic) {
    setTopics(prev => {
      const exists = prev.some(t => t.topicId === updatedTopic.topicId);
      const next = exists
        ? prev.map(t => (t.topicId === updatedTopic.topicId ? updatedTopic : t))
        : [...prev, updatedTopic];
      storage.saveTopics(next);
      return next;
    });
  }

  function handleAttemptRecorded(attempt) {
    setAttempts(prev => {
      const next = [...prev, attempt];
      storage.saveAttempts(next);
      return next;
    });
  }

  function handleTopicsReplaced(updatedPlanTopics) {
    if (!activePlanRecord) return;
    setTopics(prev => {
      const next = [
        ...prev.filter(t => t.planId !== activePlanRecord.id),
        ...updatedPlanTopics
      ];
      storage.saveTopics(next);
      return next;
    });
  }

  function handleUpdateSettings(next) {
    setSettings(next);
    storage.saveSettings(next);
  }

  function handleClearAll() {
    storage.clearAll();
    setPlans([]);
    setActivePlanId(null);
    setTopics([]);
    setAttempts([]);
    setAssessments([]);
    setAssessmentAttempts([]);
    setQueueByPlan({});
    setActiveModalAssessmentId(null);
    setCompletionPrompt(null);
    setShowBuilder(false);
  }

  const showPromptForActivePlan =
    !showBuilder &&
    completionPrompt &&
    activePlanRecord &&
    completionPrompt.planId === activePlanRecord.id;

  async function handleSignOut() {
    if (supabase) {
      await supabase.auth.signOut();
    }
    handleClearAll();
  }

  if (isSupabaseAuthEnabled && !authReady) {
    return (
      <div style={{ minHeight: "100vh", display: "grid", placeItems: "center" }}>
        <p className="muted">Loading session...</p>
      </div>
    );
  }

  if (isSupabaseAuthEnabled && (!session || recoveryMode)) {
    return (
      <AuthGate
        initialMode={recoveryMode ? "reset" : "signin"}
        onPasswordUpdated={() => setRecoveryMode(false)}
      />
    );
  }

  return (
    <Layout
      dueCount={memoryStats.dueTodayCount}
      theme={settings.theme || "bioforge"}
      userEmail={session?.user?.email || null}
      onSignOut={handleSignOut}
      onToggleTheme={() =>
        handleUpdateSettings({
          ...settings,
          theme: settings.theme === "light" ? "bioforge" : "light"
        })
      }
      onNewGoal={handleOpenNewGoal}
    >
      {showBuilder ? (
        <GoalBuilder
          useDemoMode={settings.useDemoMode}
          onPlanCreated={handlePlanCreated}
          onCancel={() => setShowBuilder(false)}
        />
      ) : (
        <div key={location.pathname}>
        <Suspense fallback={<div className="surface muted">Loading view...</div>}>
        <Routes location={location}>
          <Route
            path="/"
            element={
              <OverviewPage
                activePlanRecord={activePlanRecord}
                currentDayIndex={settings.currentDayIndex || 1}
                memoryStats={memoryStats}
                assessments={planAssessments}
                assessmentAttempts={planAssessmentAttempts}
                onNewGoal={handleOpenNewGoal}
                onSetCurrentDayIndex={(d) => handleUpdateSettings({ ...settings, currentDayIndex: d })}
                onToggleTaskStatus={handleToggleTaskStatus}
              />
            }
          />
          <Route
            path="/plans"
            element={
              <PlansPage
                plans={plans}
                activePlanId={activePlanRecord?.id}
                assessments={planAssessments}
                onSelectPlan={handleSelectPlan}
                onToggleTaskStatus={handleToggleTaskStatus}
                onOpenAssessment={handleOpenAssessment}
                onReplan={handleReplan}
                replanning={replanning}
                replanNotice={replanNotice}
              />
            }
          />
          <Route
            path="/memory"
            element={
              <MemoryPage
                activePlanRecord={activePlanRecord}
                topics={planTopics}
                attempts={planAttempts}
                memoryStats={memoryStats}
                assessments={planAssessments}
                assessmentAttempts={planAssessmentAttempts}
                onOpenAssessment={handleOpenAssessment}
                onStartTopicRevision={(topic) => setActiveRevisionTopic(topic)}
                onTopicsReplaced={handleTopicsReplaced}
              />
            }
          />
          <Route
            path="/progress"
            element={
              <ProgressPage
                activePlanRecord={activePlanRecord}
                memoryStats={memoryStats}
                assessments={planAssessments}
              />
            }
          />
          <Route
            path="/settings"
            element={
              <SettingsPage
                settings={settings}
                onUpdateSettings={handleUpdateSettings}
                onClearAll={handleClearAll}
              />
            }
          />
        </Routes>
        </Suspense>
        </div>
      )}

      {showPromptForActivePlan && (
        <div className="prompt-toast surface" role="status" aria-live="polite">
          <div className="prompt-toast-body">
            <div>
              <strong>Task completed.</strong> Would you like to test your understanding?
              <div className="muted small">
                {completionPrompt.assessments.map(a => a.level).join(" → ")} assessment ready for{" "}
                {completionPrompt.taskTitle}
              </div>
            </div>
            <div className="prompt-toast-actions">
              <button type="button" className="btn-secondary small" onClick={handleDoThisLater}>
                Do This Later
              </button>
              <button type="button" className="btn-primary small" onClick={handleTakeTestNow}>
                Take Test Now
              </button>
            </div>
          </div>
        </div>
      )}

      {(activeAssessment || activeRevisionTopic) && (
        <AssessmentModal
          assessment={activeAssessment}
          revisionTopic={activeRevisionTopic}
          activePlanRecord={activePlanRecord}
          queuedAssessments={queuedAssessmentObjects}
          intervalPolicy={settings.intervalPolicy}
          useDemoMode={settings.useDemoMode}
          onAssessmentUpdated={handleAssessmentUpdated}
          onAssessmentCompleted={handleAssessmentCompleted}
          onRevisionCompleted={handleRevisionCompleted}
          onAdvanceQueue={handleAdvanceQueue}
          onPauseAndClose={handlePauseAndClose}
        />
      )}
    </Layout>
  );
}
