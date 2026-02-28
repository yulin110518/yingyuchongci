import React, { useState, useMemo, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  CheckCircle2, 
  XCircle, 
  ArrowRight, 
  RotateCcw, 
  BookOpen, 
  AlertCircle, 
  Trophy,
  Filter,
  ChevronRight,
  Info,
  Clock,
  History,
  PlusCircle,
  Trash2,
  ArrowLeft,
  Heart,
  Star,
  Lock,
  Play,
  Home,
  Check,
  Settings
} from 'lucide-react';
import { QUESTIONS } from './data/questions';
import { Question, Difficulty, GrammarPoint, Level, StudyPlan, DailyProgress } from './types';
import { GoogleGenAI, Type } from "@google/genai";

const App: React.FC = () => {
  // --- State ---
  const [view, setView] = useState<'path' | 'quiz' | 'mistakes' | 'custom' | 'plan'>('path');
  const [currentLevelId, setCurrentLevelId] = useState(0);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, string>>({});
  const [isSubmitted, setIsSubmitted] = useState<Record<string, boolean>>({});
  const [showFeedback, setShowFeedback] = useState(false);
  const [hearts, setHearts] = useState(5);
  const [completedLevels, setCompletedLevels] = useState<number[]>([]);
  const [mistakeIds, setMistakeIds] = useState<string[]>([]);
  const [customQuestions, setCustomQuestions] = useState<Question[]>([]);
  const [customVocabulary, setCustomVocabulary] = useState<Record<number, string[]>>({});
  
  // Study Plan State
  const [studyPlan, setStudyPlan] = useState<StudyPlan>({
    startDate: new Date().toISOString(),
    targetDate: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(),
    totalDays: 90,
    dailyGoalMinutes: 60
  });
  const [dailyProgress, setDailyProgress] = useState<DailyProgress[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [studyTimeToday, setStudyTimeToday] = useState(0); // in seconds
  const [showVocabulary, setShowVocabulary] = useState(false);
  
  // --- Persistence ---
  useEffect(() => {
    const savedCompleted = localStorage.getItem('completedLevels');
    const savedMistakes = localStorage.getItem('mistakeIds');
    const savedCustom = localStorage.getItem('customQuestions');
    const savedDaily = localStorage.getItem('dailyProgress');
    const savedVocab = localStorage.getItem('customVocabulary');

    if (savedCompleted) setCompletedLevels(JSON.parse(savedCompleted));
    if (savedMistakes) setMistakeIds(JSON.parse(savedMistakes));
    if (savedCustom) setCustomQuestions(JSON.parse(savedCustom));
    if (savedDaily) setDailyProgress(JSON.parse(savedDaily));
    if (savedVocab) setCustomVocabulary(JSON.parse(savedVocab));
  }, []);

  useEffect(() => {
    localStorage.setItem('completedLevels', JSON.stringify(completedLevels));
  }, [completedLevels]);

  useEffect(() => {
    localStorage.setItem('mistakeIds', JSON.stringify(mistakeIds));
  }, [mistakeIds]);

  useEffect(() => {
    localStorage.setItem('customQuestions', JSON.stringify(customQuestions));
  }, [customQuestions]);

  useEffect(() => {
    localStorage.setItem('dailyProgress', JSON.stringify(dailyProgress));
  }, [dailyProgress]);

  useEffect(() => {
    localStorage.setItem('customVocabulary', JSON.stringify(customVocabulary));
  }, [customVocabulary]);

  // --- Study Time Tracker ---
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (view === 'quiz') {
      interval = setInterval(() => {
        setStudyTimeToday(prev => prev + 1);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [view]);

  // Update daily progress every minute or when leaving quiz
  useEffect(() => {
    if (studyTimeToday > 0 && studyTimeToday % 60 === 0) {
      updateDailyProgress(1); // Add 1 minute
    }
  }, [studyTimeToday]);

  const updateDailyProgress = (minutes: number) => {
    const today = new Date().toISOString().split('T')[0];
    setDailyProgress(prev => {
      const existing = prev.find(p => p.date === today);
      if (existing) {
        return prev.map(p => p.date === today ? { ...p, minutesSpent: p.minutesSpent + minutes } : p);
      }
      return [...prev, { date: today, minutesSpent: minutes, questionsSolved: 0, correctAnswers: 0 }];
    });
  };

  const recordQuestionResult = (isCorrect: boolean) => {
    const today = new Date().toISOString().split('T')[0];
    setDailyProgress(prev => {
      const existing = prev.find(p => p.date === today);
      if (existing) {
        return prev.map(p => p.date === today ? { 
          ...p, 
          questionsSolved: p.questionsSolved + 1,
          correctAnswers: p.correctAnswers + (isCorrect ? 1 : 0)
        } : p);
      }
      return [...prev, { date: today, minutesSpent: 0, questionsSolved: 1, correctAnswers: isCorrect ? 1 : 0 }];
    });
  };

  const resetProgress = () => {
    if (window.confirm("确定要重置所有学习进度吗？此操作不可撤销。")) {
      setCompletedLevels([]);
      setMistakeIds([]);
      setCustomQuestions([]);
      setDailyProgress([]);
      setStudyTimeToday(0);
      localStorage.clear();
      window.location.reload();
    }
  };

  const todayStats = useMemo(() => {
    const today = new Date().toISOString().split('T')[0];
    const stats = dailyProgress.find(p => p.date === today) || { minutesSpent: 0, questionsSolved: 0, correctAnswers: 0 };
    return {
      ...stats,
      accuracy: stats.questionsSolved > 0 ? Math.round((stats.correctAnswers / stats.questionsSolved) * 100) : 0,
      minutesRemaining: Math.max(0, 60 - stats.minutesSpent)
    };
  }, [dailyProgress]);

  const daysRemaining = useMemo(() => {
    const target = new Date(studyPlan.targetDate);
    const now = new Date();
    const diff = target.getTime() - now.getTime();
    return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
  }, [studyPlan.targetDate]);

  // Timer State
  const [timerEnabled, setTimerEnabled] = useState(true);
  const [timeLeft, setTimeLeft] = useState(30);
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  // --- AI Generation ---
  const generateAIQuestions = async (topic: string) => {
    setIsGenerating(true);
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: `Generate 20 high-quality English multiple-choice questions for Shandong Dongying Junior High School students (Lu Ke Edition 鲁科版). 
        Topic: ${topic}. 
        Focus on grammar, vocabulary, and common Zhongkao patterns. 
        Also provide a list of 50-80 key vocabulary words related to this topic with Chinese translations.
        Output in JSON format matching this structure: { "questions": [...], "vocabulary": ["word1: translation", "word2: translation", ...] }`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    sentence: { type: Type.STRING },
                    options: { type: Type.ARRAY, items: { type: Type.STRING } },
                    correctAnswer: { type: Type.STRING },
                    explanation: { type: Type.STRING },
                    grammarPoint: { type: Type.STRING },
                    difficulty: { type: Type.STRING },
                    example: { type: Type.STRING },
                    commonMistake: { type: Type.STRING }
                  },
                  required: ["id", "sentence", "options", "correctAnswer", "explanation", "grammarPoint", "difficulty", "example", "commonMistake"]
                }
              },
              vocabulary: {
                type: Type.ARRAY,
                items: { type: Type.STRING }
              }
            },
            required: ["questions", "vocabulary"]
          }
        }
      });

      const data = JSON.parse(response.text || "{}");
      const newQs = (data.questions || []) as Question[];
      const newVocab = (data.vocabulary || []) as string[];
      
      setCustomQuestions(prev => [...prev, ...newQs.map(q => ({ ...q, isCustom: true }))]);
      
      // Calculate which level this will belong to
      const nextLevelId = Math.floor((QUESTIONS.length + customQuestions.length) / 20);
      setCustomVocabulary(prev => ({ ...prev, [nextLevelId]: newVocab }));

      alert(`成功生成 20 道关于 ${topic} 的新题及核心词汇表！`);
    } catch (error) {
      console.error("AI Generation Error:", error);
      alert("生成失败，请检查网络或 API Key。");
    } finally {
      setIsGenerating(false);
    }
  };

  // --- Data Processing ---
  const levels = useMemo(() => {
    const allQs = [...QUESTIONS, ...customQuestions];
    const levelSize = 20;
    const result: Level[] = [];
    
    // Categorize by Grade (Mocking Lu Ke structure)
    const grades = ["六年级", "七年级", "八年级", "九年级"];
    
    for (let i = 0; i < allQs.length; i += levelSize) {
      const levelId = Math.floor(i / levelSize);
      const gradeIdx = Math.min(Math.floor(levelId / 4), grades.length - 1);
      result.push({
        id: levelId,
        title: `${grades[gradeIdx]} Unit ${ (levelId % 4) + 1 }`,
        questions: allQs.slice(i, i + levelSize),
        isLocked: levelId > 0 && !completedLevels.includes(levelId - 1),
        isCompleted: completedLevels.includes(levelId),
        grade: grades[gradeIdx],
        vocabulary: customVocabulary[levelId] || [
          "achievement: 成就", "challenge: 挑战", "determination: 决心", "opportunity: 机会", "strategy: 策略",
          "vocabulary: 词汇", "grammar: 语法", "comprehension: 理解", "fluency: 流利度", "accuracy: 准确性",
          "improvement: 提高", "progress: 进步", "success: 成功", "failure: 失败", "persistence: 坚持",
          "motivation: 动力", "discipline: 纪律", "consistency: 一致性", "efficiency: 效率", "focus: 专注",
          "perspective: 观点", "innovation: 创新", "collaboration: 协作", "leadership: 领导力", "resilience: 韧性",
          "curiosity: 好奇心", "creativity: 创造力", "critical: 批判性的", "analytical: 分析性的", "systematic: 系统性的"
        ]
      });
    }
    return result;
  }, [completedLevels, customQuestions, customVocabulary]);

  const currentLevel = levels.find(l => l.id === currentLevelId);
  const currentQuestion = currentLevel?.questions[currentIdx];

  // --- Timer Logic ---
  useEffect(() => {
    if (view === 'quiz' && timerEnabled && currentQuestion && !isSubmitted[currentQuestion.id] && !showFeedback) {
      setTimeLeft(30);
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(() => {
        setTimeLeft(prev => {
          if (prev <= 1) {
            handleCheck(true); // Auto-check on timeout
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [view, currentIdx, timerEnabled, isSubmitted, showFeedback, currentQuestion]);

  // --- Handlers ---
  const startLevel = (levelId: number) => {
    if (levels[levelId].isLocked) return;
    setCurrentLevelId(levelId);
    setCurrentIdx(0);
    setSelectedAnswers({});
    setIsSubmitted({});
    setShowFeedback(false);
    setHearts(5);
    setTimeLeft(30);
    setView('quiz');
    setShowVocabulary(true);
  };

  const handleSelectOption = (option: string) => {
    if (!currentQuestion || isSubmitted[currentQuestion.id]) return;
    setSelectedAnswers(prev => ({ ...prev, [currentQuestion.id]: option }));
  };

  const handleCheck = (isTimeout = false) => {
    if (!currentQuestion || isSubmitted[currentQuestion.id]) return;
    
    const answer = selectedAnswers[currentQuestion.id];
    if (!answer && !isTimeout) return;

    const isCorrect = answer === currentQuestion.correctAnswer;
    
    if (!isCorrect) {
      setHearts(prev => Math.max(0, prev - 1));
      setMistakeIds(prev => Array.from(new Set([...prev, currentQuestion.id])));
    }

    recordQuestionResult(isCorrect);
    setIsSubmitted(prev => ({ ...prev, [currentQuestion.id]: true }));
    setShowFeedback(true);
    if (timerRef.current) clearInterval(timerRef.current);
  };

  const handleContinue = () => {
    if (hearts <= 0) {
      setView('path');
      return;
    }

    if (currentIdx < (currentLevel?.questions.length || 0) - 1) {
      setCurrentIdx(prev => prev + 1);
      setShowFeedback(false);
      setTimeLeft(30);
    } else {
      // Level Completed
      setCompletedLevels(prev => Array.from(new Set([...prev, currentLevelId])));
      setView('path');
    }
  };

  // --- Render Helpers ---
  const renderProgressBar = () => {
    const progress = ((currentIdx + 1) / (currentLevel?.questions.length || 1)) * 100;
    return (
      <div className="sticky top-0 z-30 glass border-b border-white/5 flex items-center gap-4 w-full px-6 py-4">
        <button 
          onClick={() => setView('path')} 
          className="text-slate-400 hover:text-cyan-400 transition-colors p-2 bg-white/5 rounded-xl border border-white/10"
          title="返回主页"
        >
          <Home className="w-6 h-6" />
        </button>
        <div className="flex-1 h-3 bg-white/5 rounded-full overflow-hidden border border-white/10">
          <motion.div 
            className="h-full bg-gradient-to-r from-cyan-500 to-blue-500 shadow-[0_0_15px_rgba(34,211,238,0.5)]"
            initial={{ width: 0 }}
            animate={{ width: `${progress}%` }}
            transition={{ duration: 0.5 }}
          />
        </div>
        <div className="flex items-center gap-1 text-rose-500 font-black neon-text">
          <Heart className="w-6 h-6 fill-current" />
          <span className="text-xl font-mono">{hearts}</span>
        </div>
      </div>
    );
  };

  // --- Views ---
  if (view === 'path') {
    return (
      <div className="min-h-screen font-sans text-slate-100 pb-24 relative overflow-hidden">
        {/* Futuristic Background Accents */}
        <div className="fixed top-[-10%] left-[-10%] w-[40%] h-[40%] bg-cyan-500/10 rounded-full blur-[120px] animate-pulse-glow" />
        <div className="fixed bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-purple-500/10 rounded-full blur-[120px] animate-pulse-glow" />

        <header className="glass sticky top-0 z-20 border-b border-white/5">
          <div className="max-w-6xl mx-auto px-6 h-20 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-cyan-500 rounded-xl flex items-center justify-center shadow-[0_0_20px_rgba(34,211,238,0.4)]">
                <BookOpen className="w-6 h-6 text-slate-900" />
              </div>
              <h1 className="text-2xl font-black tracking-tighter neon-text italic uppercase">LUKE_OS</h1>
            </div>
            <div className="flex items-center gap-4">
              <div className="hidden md:flex flex-col items-end">
                <div className="text-[10px] font-mono text-slate-500 uppercase tracking-widest">90_DAY_CHALLENGE</div>
                <div className="text-sm font-black text-cyan-400">DAY 01 / 90</div>
              </div>
              <button 
                onClick={() => setTimerEnabled(!timerEnabled)} 
                className={`p-3 rounded-xl transition-all border ${timerEnabled ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-400 shadow-[0_0_15px_rgba(34,211,238,0.2)]' : 'bg-white/5 border-white/10 text-slate-500'}`}
                title={timerEnabled ? "计时器已开启" : "计时器已关闭"}
              >
                <Clock className="w-6 h-6" />
              </button>
            </div>
          </div>
        </header>

        <main className="max-w-6xl mx-auto px-6 py-12">
          <div className="flex flex-col gap-12">
            {/* 90-Day Progress Dashboard */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="col-span-1 md:col-span-2 glass p-8 rounded-3xl border border-white/5 relative overflow-hidden group">
                <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity">
                  <Trophy className="w-32 h-32" />
                </div>
                <div className="relative z-10">
                  <h3 className="text-slate-400 font-mono text-xs tracking-[0.3em] mb-2 uppercase">MISSION_PROGRESS</h3>
                  <div className="flex items-end gap-3 mb-6">
                    <span className="text-6xl font-black italic tracking-tighter text-white">100+</span>
                    <span className="text-slate-500 font-bold mb-2">TARGET_SCORE</span>
                  </div>
                  <div className="space-y-4">
                    <div className="flex justify-between text-xs font-mono">
                      <span className="text-slate-400">{daysRemaining} DAYS TO ZHONGKAO</span>
                      <span className="text-cyan-400">{Math.round(((90 - daysRemaining) / 90) * 100)}% COMPLETE</span>
                    </div>
                    <div className="h-4 bg-white/5 rounded-full overflow-hidden border border-white/10 p-1">
                      <div 
                        className="h-full bg-gradient-to-r from-cyan-500 to-purple-500 rounded-full shadow-[0_0_15px_rgba(34,211,238,0.5)] transition-all duration-1000" 
                        style={{ width: `${Math.max(1, ((90 - daysRemaining) / 90) * 100)}%` }}
                      />
                    </div>
                  </div>
                </div>
              </div>
              
              <div className="glass p-8 rounded-3xl border border-white/5 flex flex-col justify-between">
                <div>
                  <h3 className="text-slate-400 font-mono text-xs tracking-[0.3em] mb-6 uppercase">DAILY_QUOTA</h3>
                  <div className="flex items-center gap-4 mb-4">
                    <div className="w-12 h-12 rounded-2xl bg-purple-500/20 border border-purple-500/30 flex items-center justify-center text-purple-400">
                      <Clock className="w-6 h-6" />
                    </div>
                    <div>
                      <div className="text-2xl font-black text-white">{todayStats.minutesRemaining} MIN</div>
                      <div className="text-[10px] text-slate-500 font-mono">STUDY_TIME_REMAINING</div>
                    </div>
                  </div>
                  <div className="h-2 bg-white/5 rounded-full overflow-hidden mb-6">
                    <div 
                      className="h-full bg-purple-500 shadow-[0_0_10px_rgba(168,85,247,0.5)] transition-all duration-1000"
                      style={{ width: `${Math.min(100, (todayStats.minutesSpent / 60) * 100)}%` }}
                    />
                  </div>
                </div>
                <button 
                  onClick={() => startLevel(completedLevels.length)}
                  className="w-full py-4 bg-cyan-500 text-slate-900 font-black italic tracking-widest rounded-2xl shadow-[0_0_30px_rgba(34,211,238,0.3)] hover:bg-cyan-400 transition-all active:translate-y-1"
                >
                  START_TODAY
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between">
              <h2 className="text-3xl font-black italic tracking-widest text-cyan-400 neon-text uppercase">CURRICULUM_MAP</h2>
              <div className="px-4 py-1 rounded-full bg-white/5 border border-white/10 text-[10px] font-mono tracking-[0.3em] text-slate-400">
                LUKE_EDITION_V1.0
              </div>
            </div>

            <div className="flex gap-8 overflow-x-auto pb-12 pt-8 scrollbar-hide snap-x">
              {levels.map((level, index) => (
                <div key={level.id} className="flex-shrink-0 snap-center flex flex-col items-center gap-8 group">
                  <div className="relative flex flex-col items-center">
                    {/* Connecting Line */}
                    {index < levels.length - 1 && (
                      <div className="absolute left-[100%] top-1/2 -translate-y-1/2 w-8 h-[2px] bg-gradient-to-r from-cyan-500/50 to-transparent" />
                    )}
                    
                    <motion.button
                      whileHover={!level.isLocked ? { scale: 1.05, rotate: 5 } : {}}
                      whileTap={!level.isLocked ? { scale: 0.95 } : {}}
                      onClick={() => startLevel(level.id)}
                      className={`w-32 h-32 rounded-2xl flex items-center justify-center border-2 transition-all relative overflow-hidden ${
                        level.isLocked 
                          ? 'bg-white/5 border-white/10 text-slate-600 cursor-not-allowed' 
                          : level.isCompleted
                            ? 'bg-cyan-500/20 border-cyan-400 text-cyan-400 shadow-[0_0_30px_rgba(34,211,238,0.3)]'
                            : 'bg-purple-500/20 border-purple-400 text-purple-400 shadow-[0_0_30px_rgba(192,132,252,0.3)]'
                      }`}
                    >
                      {/* Background Pattern */}
                      <div className="absolute inset-0 opacity-10 pointer-events-none">
                        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,_var(--tw-gradient-stops))] from-white via-transparent to-transparent" />
                      </div>

                      {level.isLocked ? <Lock className="w-10 h-10" /> : level.isCompleted ? <Trophy className="w-12 h-12" /> : <Play className="w-14 h-14 fill-current ml-1" />}
                      
                      {/* Active Indicator */}
                      {!level.isLocked && !level.isCompleted && (
                        <div className="absolute -top-6 bg-cyan-500 text-slate-900 px-3 py-1 rounded-md shadow-[0_0_15px_rgba(34,211,238,0.5)] animate-bounce">
                          <span className="font-black text-[10px] uppercase tracking-tighter">INITIATE</span>
                        </div>
                      )}
                    </motion.button>
                  </div>

                  <div className="text-center space-y-1">
                    <div className="font-mono text-xs text-slate-500 tracking-widest">UNIT_0{level.id + 1}</div>
                    <div className={`font-black text-xl italic tracking-tight ${level.isLocked ? 'text-slate-600' : 'text-white'}`}>
                      {level.title}
                    </div>
                    <div className={`text-[9px] font-bold px-2 py-0.5 rounded border inline-block uppercase tracking-widest ${
                      level.isCompleted ? 'border-cyan-500/30 text-cyan-500' : level.isLocked ? 'border-white/5 text-slate-700' : 'border-purple-500/30 text-purple-500'
                    }`}>
                      {level.isCompleted ? 'CLEARED' : level.isLocked ? 'LOCKED' : 'ACTIVE'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </main>

        {/* Bottom Nav */}
        <nav className="fixed bottom-0 left-0 right-0 glass border-t border-white/5 p-4 flex justify-around items-center z-20">
          <button onClick={() => setView('path')} className={`flex flex-col items-center gap-1 transition-all ${view === 'path' ? 'text-cyan-400 neon-text' : 'text-slate-500 hover:text-slate-300'}`}>
            <Home className="w-6 h-6" />
            <span className="text-[9px] font-mono font-bold tracking-widest uppercase">MAP</span>
          </button>
          <button onClick={() => setView('plan')} className={`flex flex-col items-center gap-1 transition-all ${view === 'plan' ? 'text-cyan-400 neon-text' : 'text-slate-500 hover:text-slate-300'}`}>
            <Trophy className="w-6 h-6" />
            <span className="text-[9px] font-mono font-bold tracking-widest uppercase">GOAL</span>
          </button>
          <button onClick={() => setView('mistakes')} className={`flex flex-col items-center gap-1 transition-all ${view === 'mistakes' ? 'text-rose-400 neon-text' : 'text-slate-500 hover:text-slate-300'}`}>
            <History className="w-6 h-6" />
            <span className="text-[9px] font-mono font-bold tracking-widest uppercase">LOGS</span>
          </button>
          <button onClick={() => setView('custom')} className={`flex flex-col items-center gap-1 transition-all ${view === 'custom' ? 'text-purple-400 neon-text' : 'text-slate-500 hover:text-slate-300'}`}>
            <PlusCircle className="w-6 h-6" />
            <span className="text-[9px] font-mono font-bold tracking-widest uppercase">FORGE</span>
          </button>
        </nav>
      </div>
    );
  }

  if (view === 'custom') {
    return (
      <div className="min-h-screen font-sans text-slate-100 pb-24 relative overflow-hidden">
        <div className="fixed top-[-10%] left-[-10%] w-[40%] h-[40%] bg-purple-500/10 rounded-full blur-[120px]" />

        <header className="glass sticky top-0 z-20 border-b border-white/5">
          <div className="max-w-2xl mx-auto px-6 h-20 flex items-center gap-4">
            <button onClick={() => setView('path')} className="p-2 text-slate-400 hover:text-purple-400 transition-colors">
              <ArrowLeft className="w-7 h-7" />
            </button>
            <h2 className="text-2xl font-black italic tracking-tighter neon-text uppercase">AI_FORGE</h2>
          </div>
        </header>

        <main className="max-w-2xl mx-auto px-6 py-12">
          <div className="space-y-8">
            <div className="glass p-8 rounded-3xl border border-white/5">
              <h3 className="text-xl font-black italic mb-4 text-purple-400 uppercase">GENERATE_NEW_CHALLENGE</h3>
              <p className="text-slate-400 text-sm mb-8">输入任何鲁科版教材的主题（如：九年级 Unit 1, 被动语态, 中考词汇），AI 将为你即时生成 5 道针对性练习题。</p>
              
              <div className="flex flex-col gap-4">
                <input 
                  type="text" 
                  placeholder="例如：九年级 Unit 1 语法点..."
                  id="ai-topic-input"
                  className="w-full bg-white/5 border border-white/10 rounded-2xl px-6 py-4 text-white focus:outline-none focus:border-purple-500 transition-all"
                />
                <button 
                  disabled={isGenerating}
                  onClick={() => {
                    const input = document.getElementById('ai-topic-input') as HTMLInputElement;
                    if (input.value) generateAIQuestions(input.value);
                  }}
                  className={`w-full py-5 rounded-2xl font-black italic tracking-widest transition-all flex items-center justify-center gap-3 ${
                    isGenerating ? 'bg-white/5 text-slate-500 cursor-not-allowed' : 'bg-purple-500 text-white shadow-[0_0_30px_rgba(192,132,252,0.3)] hover:bg-purple-400'
                  }`}
                >
                  {isGenerating ? (
                    <>
                      <div className="w-5 h-5 border-2 border-slate-500 border-t-transparent rounded-full animate-spin" />
                      GENERATING...
                    </>
                  ) : (
                    <>
                      <PlusCircle className="w-6 h-6" />
                      FORGE_QUESTIONS
                    </>
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-4">
              <h3 className="text-slate-400 font-mono text-xs tracking-[0.3em] uppercase">FORGED_HISTORY</h3>
              {customQuestions.length === 0 ? (
                <div className="text-center py-12 text-slate-600 font-mono text-sm">NO_DATA_FOUND</div>
              ) : (
                customQuestions.map((q, idx) => (
                  <div key={idx} className="glass p-6 rounded-2xl border border-white/5 flex items-center justify-between">
                    <div className="flex-1">
                      <div className="text-xs font-mono text-purple-400 mb-1">AI_GENERATED_UNIT</div>
                      <div className="text-sm font-medium text-slate-200 line-clamp-1">{q.sentence}</div>
                    </div>
                    <div className="text-xs font-mono text-slate-500">ID_{q.id.slice(0,4)}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </main>

        {/* Bottom Nav */}
        <nav className="fixed bottom-0 left-0 right-0 glass border-t border-white/5 p-4 flex justify-around items-center z-20">
          <button onClick={() => setView('path')} className={`flex flex-col items-center gap-1 transition-all ${view === 'path' ? 'text-cyan-400 neon-text' : 'text-slate-500 hover:text-slate-300'}`}>
            <Home className="w-6 h-6" />
            <span className="text-[9px] font-mono font-bold tracking-widest uppercase">MAP</span>
          </button>
          <button onClick={() => setView('plan')} className={`flex flex-col items-center gap-1 transition-all ${view === 'plan' ? 'text-cyan-400 neon-text' : 'text-slate-500 hover:text-slate-300'}`}>
            <Trophy className="w-6 h-6" />
            <span className="text-[9px] font-mono font-bold tracking-widest uppercase">GOAL</span>
          </button>
          <button onClick={() => setView('mistakes')} className={`flex flex-col items-center gap-1 transition-all ${view === 'mistakes' ? 'text-rose-400 neon-text' : 'text-slate-500 hover:text-slate-300'}`}>
            <History className="w-6 h-6" />
            <span className="text-[9px] font-mono font-bold tracking-widest uppercase">LOGS</span>
          </button>
          <button onClick={() => setView('custom')} className={`flex flex-col items-center gap-1 transition-all ${view === 'custom' ? 'text-purple-400 neon-text' : 'text-slate-500 hover:text-slate-300'}`}>
            <PlusCircle className="w-6 h-6" />
            <span className="text-[9px] font-mono font-bold tracking-widest uppercase">FORGE</span>
          </button>
        </nav>
      </div>
    );
  }

  if (view === 'plan') {
    return (
      <div className="min-h-screen font-sans text-slate-100 pb-24 relative overflow-hidden">
        <div className="fixed top-[-10%] left-[-10%] w-[40%] h-[40%] bg-cyan-500/10 rounded-full blur-[120px]" />

        <header className="glass sticky top-0 z-20 border-b border-white/5">
          <div className="max-w-2xl mx-auto px-6 h-20 flex items-center gap-4">
            <button onClick={() => setView('path')} className="p-2 text-slate-400 hover:text-cyan-400 transition-colors">
              <ArrowLeft className="w-7 h-7" />
            </button>
            <h2 className="text-2xl font-black italic tracking-tighter neon-text uppercase">90_DAY_STRATEGY</h2>
          </div>
        </header>

        <main className="max-w-2xl mx-auto px-6 py-12">
          <div className="space-y-8">
            <div className="glass p-8 rounded-3xl border border-white/5 bg-gradient-to-br from-cyan-500/5 to-transparent">
              <h3 className="text-xl font-black italic mb-6 text-cyan-400 uppercase">ZHONGKAO_100+_ROADMAP</h3>
              <div className="grid grid-cols-2 gap-4 mb-8">
                <div className="p-4 rounded-2xl bg-white/5 border border-white/10">
                  <div className="text-[10px] font-mono text-slate-500 uppercase mb-1">CURRENT_PHASE</div>
                  <div className="text-lg font-black text-white italic">PHASE_1: CORE</div>
                </div>
                <div className="p-4 rounded-2xl bg-white/5 border border-white/10">
                  <div className="text-[10px] font-mono text-slate-500 uppercase mb-1">DAYS_REMAINING</div>
                  <div className="text-lg font-black text-white italic">{daysRemaining} DAYS</div>
                </div>
              </div>
              <div className="space-y-6">
                <div className="flex gap-4">
                  <div className="w-8 h-8 rounded-full bg-cyan-500 flex items-center justify-center text-slate-900 font-black text-xs">01</div>
                  <div>
                    <div className="font-bold text-slate-200">Day 1-30: 鲁科版教材核心词汇与语法</div>
                    <div className="text-xs text-slate-500 mt-1">重点攻克 6-9 年级教材中的 1600 个核心词汇及基础语法体系。</div>
                  </div>
                </div>
                <div className={`flex gap-4 ${daysRemaining > 60 ? 'opacity-50' : ''}`}>
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center font-black text-xs ${daysRemaining <= 60 ? 'bg-cyan-500 text-slate-900' : 'bg-white/10 text-slate-400'}`}>02</div>
                  <div>
                    <div className="font-bold text-slate-200">Day 31-60: 中考专项突破</div>
                    <div className="text-xs text-slate-500 mt-1">针对东营中考题型：完形填空、阅读理解、任务型阅读专项训练。</div>
                  </div>
                </div>
                <div className={`flex gap-4 ${daysRemaining > 30 ? 'opacity-50' : ''}`}>
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center font-black text-xs ${daysRemaining <= 30 ? 'bg-cyan-500 text-slate-900' : 'bg-white/10 text-slate-400'}`}>03</div>
                  <div>
                    <div className="font-bold text-slate-200">Day 61-90: 全真模拟与冲刺</div>
                    <div className="text-xs text-slate-500 mt-1">120分全真试卷模拟，查漏补缺，确保稳定在 100 分以上。</div>
                  </div>
                </div>
              </div>
            </div>

            <div className="glass p-8 rounded-3xl border border-white/5">
              <h3 className="text-slate-400 font-mono text-xs tracking-[0.3em] mb-6 uppercase">VOCABULARY_GOALS</h3>
              <div className="space-y-4">
                <div className="flex justify-between items-center">
                  <span className="text-slate-300">Daily Target</span>
                  <span className="text-cyan-400 font-bold">60-100 Words</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-300">Total Target</span>
                  <span className="text-cyan-400 font-bold">2500+ Words</span>
                </div>
                <div className="p-4 rounded-xl bg-white/5 border border-white/10 text-xs text-slate-500 leading-relaxed">
                  每个单元（60分钟）现在包含 20-30 道深度语境题和 50-80 个核心词汇。系统通过 AI 动态生成题目，确保你接触到的语料库是无限的且贴合中考趋势。
                </div>
              </div>
            </div>

            <div className="glass p-8 rounded-3xl border border-white/5">
              <h3 className="text-slate-400 font-mono text-xs tracking-[0.3em] mb-6 uppercase">STUDY_STATS</h3>
              <div className="grid grid-cols-3 gap-4 text-center">
                <div>
                  <div className="text-2xl font-black text-white">{todayStats.minutesSpent}</div>
                  <div className="text-[10px] text-slate-500 font-mono uppercase">MIN_TODAY</div>
                </div>
                <div>
                  <div className="text-2xl font-black text-white">{todayStats.questionsSolved}</div>
                  <div className="text-[10px] text-slate-500 font-mono uppercase">QS_SOLVED</div>
                </div>
                <div>
                  <div className="text-2xl font-black text-white">{todayStats.accuracy}%</div>
                  <div className="text-[10px] text-slate-500 font-mono uppercase">ACCURACY</div>
                </div>
              </div>
            </div>

            <button 
              onClick={resetProgress}
              className="w-full py-4 border border-rose-500/30 text-rose-500 font-mono text-xs tracking-widest rounded-2xl hover:bg-rose-500/10 transition-all"
            >
              RESET_ALL_DATA
            </button>
          </div>
        </main>

        {/* Bottom Nav */}
        <nav className="fixed bottom-0 left-0 right-0 glass border-t border-white/5 p-4 flex justify-around items-center z-20">
          <button onClick={() => setView('path')} className={`flex flex-col items-center gap-1 transition-all ${view === 'path' ? 'text-cyan-400 neon-text' : 'text-slate-500 hover:text-slate-300'}`}>
            <Home className="w-6 h-6" />
            <span className="text-[9px] font-mono font-bold tracking-widest uppercase">MAP</span>
          </button>
          <button onClick={() => setView('plan')} className={`flex flex-col items-center gap-1 transition-all ${view === 'plan' ? 'text-cyan-400 neon-text' : 'text-slate-500 hover:text-slate-300'}`}>
            <Trophy className="w-6 h-6" />
            <span className="text-[9px] font-mono font-bold tracking-widest uppercase">GOAL</span>
          </button>
          <button onClick={() => setView('mistakes')} className={`flex flex-col items-center gap-1 transition-all ${view === 'mistakes' ? 'text-rose-400 neon-text' : 'text-slate-500 hover:text-slate-300'}`}>
            <History className="w-6 h-6" />
            <span className="text-[9px] font-mono font-bold tracking-widest uppercase">LOGS</span>
          </button>
          <button onClick={() => setView('custom')} className={`flex flex-col items-center gap-1 transition-all ${view === 'custom' ? 'text-purple-400 neon-text' : 'text-slate-500 hover:text-slate-300'}`}>
            <PlusCircle className="w-6 h-6" />
            <span className="text-[9px] font-mono font-bold tracking-widest uppercase">FORGE</span>
          </button>
        </nav>
      </div>
    );
  }

  if (view === 'quiz') {
    if (!currentQuestion) return null;

    if (showVocabulary && currentLevel?.vocabulary) {
      return (
        <div className="min-h-screen flex flex-col font-sans text-slate-100 relative overflow-hidden bg-slate-950">
          <div className="fixed top-[-10%] left-[-10%] w-[40%] h-[40%] bg-purple-500/10 rounded-full blur-[120px]" />
          <main className="flex-1 max-w-2xl mx-auto w-full px-6 py-12 z-10">
            <div className="space-y-8">
              <div className="space-y-2">
                <div className="text-[10px] font-mono tracking-[0.4em] text-purple-500 uppercase">Mission_Briefing</div>
                <h2 className="text-3xl font-black italic tracking-tight text-white uppercase">
                  {currentLevel.title} VOCABULARY_CORE
                </h2>
                <p className="text-slate-400 text-sm font-mono">ESTIMATED_STUDY_TIME: 20-30 MIN</p>
              </div>

              <div className="glass rounded-[32px] p-8 border border-white/10 shadow-2xl max-h-[50vh] overflow-y-auto custom-scrollbar">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {currentLevel.vocabulary.map((word, idx) => {
                    const [en, zh] = word.includes(':') ? word.split(':') : [word, ''];
                    return (
                      <div key={idx} className="flex items-center justify-between p-4 rounded-xl bg-white/5 border border-white/5 hover:border-purple-500/30 transition-all group">
                        <div className="flex items-center gap-4">
                          <span className="text-[10px] font-mono text-slate-600 group-hover:text-purple-400">{(idx + 1).toString().padStart(2, '0')}</span>
                          <div className="flex flex-col">
                            <span className="text-lg font-bold text-white">{en.trim()}</span>
                            {zh && <span className="text-xs text-slate-400">{zh.trim()}</span>}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="p-6 rounded-2xl bg-cyan-500/5 border border-cyan-500/20">
                <p className="text-xs text-cyan-100/60 leading-relaxed">
                  <span className="font-black text-cyan-400 mr-2">PRO_TIP:</span>
                  建议先大声朗读并记忆以上单词。本单元包含 15 道深度练习题，旨在通过语境巩固这些核心词汇。
                </p>
              </div>

              <button
                onClick={() => setShowVocabulary(false)}
                className="w-full py-6 bg-purple-500 text-white font-black italic tracking-[0.2em] rounded-2xl shadow-[0_0_40px_rgba(168,85,247,0.4)] hover:bg-purple-400 transition-all active:translate-y-1 text-xl"
              >
                INITIALIZE_QUIZ_MODE
              </button>
            </div>
          </main>
        </div>
      );
    }

    const submitted = isSubmitted[currentQuestion.id];
    const selected = selectedAnswers[currentQuestion.id];
    const isCorrect = selected === currentQuestion.correctAnswer;

    return (
      <div className="min-h-screen flex flex-col font-sans text-slate-100 relative overflow-hidden">
        {/* Futuristic Background Accents */}
        <div className="fixed top-[-10%] left-[-10%] w-[40%] h-[40%] bg-cyan-500/5 rounded-full blur-[120px]" />
        
        {renderProgressBar()}

        <main className="flex-1 max-w-2xl mx-auto w-full px-6 py-8 z-10">
          <div className="space-y-10">
            {/* Timer Display */}
            {timerEnabled && !submitted && (
              <div className="flex items-center justify-center">
                <div className={`flex items-center gap-3 px-8 py-4 rounded-2xl font-mono font-black text-3xl border transition-all ${
                  timeLeft < 10 ? 'bg-rose-500/20 border-rose-500 text-rose-400 animate-pulse shadow-[0_0_20px_rgba(244,63,94,0.3)]' : 'bg-cyan-500/10 border-cyan-500/50 text-cyan-400 shadow-[0_0_20px_rgba(34,211,238,0.2)]'
                }`}>
                  <Clock className="w-8 h-8" />
                  {timeLeft}s
                </div>
              </div>
            )}

            <div className="space-y-2">
              <div className="text-[10px] font-mono tracking-[0.4em] text-cyan-500/60 uppercase">Task_Objective</div>
              <h2 className="text-2xl md:text-3xl font-black italic tracking-tight text-white">
                SELECT_CORRECT_SYNTAX:
              </h2>
            </div>

            <div className="glass rounded-[32px] p-10 border border-white/10 shadow-2xl relative overflow-hidden">
              <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-cyan-500/50 to-transparent" />
              <div className="text-2xl md:text-3xl font-medium leading-relaxed text-slate-200">
                {currentQuestion.sentence.split('______')[0]}
                <span className={`inline-block min-w-[140px] border-b-2 px-2 mx-1 text-center transition-all duration-300 font-bold ${
                  submitted ? (isCorrect ? 'text-cyan-400 border-cyan-400 neon-text' : 'text-rose-400 border-rose-400 neon-text') : 'text-purple-400 border-purple-400/30'
                }`}>
                  {selected || '______'}
                </span>
                {currentQuestion.sentence.split('______')[1]}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4">
              {currentQuestion.options.map((option, idx) => (
                <motion.button
                  key={option}
                  whileHover={!submitted ? { x: 10, backgroundColor: 'rgba(255,255,255,0.05)' } : {}}
                  whileTap={!submitted ? { scale: 0.98 } : {}}
                  onClick={() => handleSelectOption(option)}
                  disabled={submitted}
                  className={`group relative flex items-center p-6 rounded-2xl border transition-all text-xl font-bold ${
                    submitted
                      ? option === currentQuestion.correctAnswer
                        ? 'bg-cyan-500/20 border-cyan-500 text-cyan-400 shadow-[0_0_20px_rgba(34,211,238,0.2)]'
                        : selected === option
                          ? 'bg-rose-500/20 border-rose-500 text-rose-400 shadow-[0_0_20px_rgba(244,63,94,0.2)]'
                          : 'bg-white/5 border-white/5 text-slate-600 opacity-40'
                      : selected === option
                        ? 'bg-purple-500/20 border-purple-500 text-purple-400 shadow-[0_0_20px_rgba(192,132,252,0.2)]'
                        : 'bg-white/5 border-white/10 text-slate-300 hover:border-white/20'
                  }`}
                >
                  <span className="w-10 h-10 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center mr-6 font-mono text-xs text-slate-500 group-hover:text-cyan-400 transition-colors">
                    0{idx + 1}
                  </span>
                  {option}
                </motion.button>
              ))}
            </div>
          </div>
        </main>

        {/* Footer Action Bar */}
        <footer className={`p-8 glass border-t border-white/10 transition-all duration-500 z-20 ${
          submitted 
            ? isCorrect ? 'bg-cyan-500/10' : 'bg-rose-500/10'
            : ''
        }`}>
          <div className="max-w-2xl mx-auto flex flex-col md:flex-row items-center justify-between gap-8">
            {submitted ? (
              <div className="flex-1 flex items-start gap-6">
                <div className={`p-4 rounded-2xl border ${isCorrect ? 'bg-cyan-500/20 border-cyan-500 text-cyan-400 shadow-[0_0_20px_rgba(34,211,238,0.3)]' : 'bg-rose-500/20 border-rose-500 text-rose-400 shadow-[0_0_20px_rgba(244,63,94,0.3)]'}`}>
                  {isCorrect ? <CheckCircle2 className="w-10 h-10" /> : <XCircle className="w-10 h-10" />}
                </div>
                <div className="space-y-1">
                  <h3 className={`text-2xl font-black italic tracking-tight ${isCorrect ? 'text-cyan-400' : 'text-rose-400'}`}>
                    {isCorrect ? 'SUCCESS_VALIDATED' : 'ERROR_DETECTED'}
                  </h3>
                  <p className={`text-sm font-medium leading-relaxed ${isCorrect ? 'text-cyan-100/70' : 'text-rose-100/70'}`}>
                    {currentQuestion.explanation}
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <div className="hidden md:block text-slate-500 font-mono text-[10px] tracking-[0.5em] uppercase">
                  AWAITING_INPUT...
                </div>
                {currentIdx > 0 && (
                  <button 
                    onClick={() => {
                      setCurrentIdx(prev => prev - 1);
                      setShowFeedback(false);
                    }}
                    className="text-cyan-500 hover:text-cyan-400 text-xs font-mono flex items-center gap-1 transition-colors"
                  >
                    <ArrowLeft className="w-3 h-3" /> PREVIOUS_STEP
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-col md:flex-row gap-4 w-full md:w-auto">
              {!submitted && (
                <button
                  onClick={() => setView('path')}
                  className="px-8 py-5 rounded-2xl text-xl font-black italic tracking-widest border border-rose-500/30 bg-rose-500/10 text-rose-400 hover:bg-rose-500/20 transition-all"
                >
                  QUIT
                </button>
              )}
              <button
                onClick={submitted ? handleContinue : () => handleCheck()}
                disabled={!selected && !submitted}
                className={`flex-1 md:flex-none px-16 py-5 rounded-2xl text-xl font-black italic tracking-widest border transition-all active:translate-y-1 ${
                  submitted
                    ? isCorrect 
                      ? 'bg-cyan-500 border-cyan-400 text-slate-900 shadow-[0_0_30px_rgba(34,211,238,0.4)] hover:bg-cyan-400' 
                      : 'bg-rose-500 border-rose-400 text-white shadow-[0_0_30px_rgba(244,63,94,0.4)] hover:bg-rose-400'
                    : selected
                      ? 'bg-purple-500 border-purple-400 text-white shadow-[0_0_30px_rgba(192,132,252,0.4)] hover:bg-purple-400'
                      : 'bg-white/5 border-white/10 text-slate-600 cursor-not-allowed'
                }`}
              >
                {submitted ? (hearts <= 0 ? 'TERMINATE' : 'PROCEED') : 'VALIDATE'}
              </button>
            </div>
          </div>
        </footer>
      </div>
    );
  }

  if (view === 'mistakes') {
    return (
      <div className="min-h-screen font-sans text-slate-100 pb-24 relative overflow-hidden">
        <div className="fixed top-[-10%] left-[-10%] w-[40%] h-[40%] bg-rose-500/10 rounded-full blur-[120px]" />

        <header className="glass sticky top-0 z-20 border-b border-white/5">
          <div className="max-w-2xl mx-auto px-6 h-20 flex items-center gap-4">
            <button onClick={() => setView('path')} className="p-2 text-slate-400 hover:text-cyan-400 transition-colors">
              <ArrowLeft className="w-7 h-7" />
            </button>
            <h2 className="text-2xl font-black italic tracking-tighter neon-text">ERROR_LOGS</h2>
          </div>
        </header>

        <main className="max-w-2xl mx-auto px-6 py-10 z-10 relative">
          {mistakeIds.length === 0 ? (
            <div className="glass text-center py-24 rounded-[40px] border border-white/10 shadow-2xl">
              <Star className="w-20 h-20 text-cyan-400 mx-auto mb-6 animate-pulse shadow-[0_0_20px_rgba(34,211,238,0.3)]" />
              <h3 className="text-2xl font-black italic text-white">ZERO_ERRORS_FOUND</h3>
              <p className="text-slate-500 font-mono text-xs tracking-widest mt-2">SYSTEM_INTEGRITY: 100%</p>
            </div>
          ) : (
            <div className="space-y-6">
              {QUESTIONS.filter(q => mistakeIds.includes(q.id)).map(q => (
                <div key={q.id} className="glass p-8 rounded-3xl border border-white/10 shadow-xl hover:border-white/20 transition-all group">
                  <div className="flex items-center gap-2 mb-4">
                    <span className="text-[9px] font-mono font-bold uppercase tracking-[0.2em] px-2 py-1 bg-rose-500/20 text-rose-400 border border-rose-500/30 rounded">
                      {q.grammarPoint}
                    </span>
                  </div>
                  <p className="text-xl font-bold text-white mb-6 leading-relaxed italic">
                    {q.sentence.replace('______', `(${q.correctAnswer})`)}
                  </p>
                  <div className="bg-cyan-500/5 p-5 rounded-xl border border-cyan-500/20 relative overflow-hidden">
                    <div className="absolute top-0 left-0 w-1 h-full bg-cyan-500/50" />
                    <p className="text-sm text-cyan-100/70 font-medium leading-relaxed">
                      <span className="font-black text-cyan-400 mr-2 font-mono text-xs">ANALYSIS:</span>{q.explanation}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </main>
        
        {/* Bottom Nav */}
        <nav className="fixed bottom-0 left-0 right-0 glass border-t border-white/5 p-4 flex justify-around items-center z-20">
          <button onClick={() => setView('path')} className="flex flex-col items-center gap-1 text-slate-500 hover:text-slate-300 transition-all">
            <Home className="w-6 h-6" />
            <span className="text-[9px] font-mono font-bold tracking-widest">CORE</span>
          </button>
          <button onClick={() => setView('mistakes')} className="flex flex-col items-center gap-1 text-rose-400 neon-text transition-all">
            <History className="w-6 h-6" />
            <span className="text-[9px] font-mono font-bold tracking-widest">LOGS</span>
          </button>
          <button onClick={() => setView('custom')} className="flex flex-col items-center gap-1 text-slate-500 hover:text-slate-300 transition-all">
            <PlusCircle className="w-6 h-6" />
            <span className="text-[9px] font-mono font-bold tracking-widest">FORGE</span>
          </button>
        </nav>
      </div>
    );
  }

  if (view === 'custom') {
    return (
      <div className="min-h-screen font-sans text-slate-100 pb-24 relative overflow-hidden">
        <div className="fixed top-[-10%] left-[-10%] w-[40%] h-[40%] bg-purple-500/10 rounded-full blur-[120px]" />

        <header className="glass sticky top-0 z-20 border-b border-white/5">
          <div className="max-w-2xl mx-auto px-6 h-20 flex items-center gap-4">
            <button onClick={() => setView('path')} className="p-2 text-slate-400 hover:text-purple-400 transition-colors">
              <ArrowLeft className="w-7 h-7" />
            </button>
            <h2 className="text-2xl font-black italic tracking-tighter neon-text">SYNTAX_FORGE</h2>
          </div>
        </header>

        <main className="max-w-2xl mx-auto px-6 py-10 z-10 relative">
          <div className="glass rounded-[40px] p-12 border border-white/10 shadow-2xl space-y-10 relative overflow-hidden">
             <div className="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-transparent via-purple-500/50 to-transparent" />
             <div className="text-center space-y-4">
               <div className="w-20 h-20 bg-purple-500/20 rounded-2xl border border-purple-500/50 flex items-center justify-center mx-auto shadow-[0_0_20px_rgba(192,132,252,0.3)]">
                 <PlusCircle className="w-12 h-12 text-purple-400" />
               </div>
               <h3 className="text-3xl font-black italic text-white tracking-tight">FORGE_NEW_MODULES</h3>
               <p className="text-slate-500 font-mono text-xs tracking-widest">STATUS: SYSTEM_UPGRADE_IN_PROGRESS</p>
             </div>
             <button onClick={() => setView('path')} className="w-full py-5 bg-purple-500 text-slate-900 rounded-2xl font-black text-xl italic tracking-widest shadow-[0_0_30px_rgba(192,132,252,0.4)] hover:bg-purple-400 transition-all active:translate-y-1">
               RETURN_TO_CORE
             </button>
          </div>
        </main>

        {/* Bottom Nav */}
        <nav className="fixed bottom-0 left-0 right-0 glass border-t border-white/5 p-4 flex justify-around items-center z-20">
          <button onClick={() => setView('path')} className="flex flex-col items-center gap-1 text-slate-500 hover:text-slate-300 transition-all">
            <Home className="w-6 h-6" />
            <span className="text-[9px] font-mono font-bold tracking-widest">CORE</span>
          </button>
          <button onClick={() => setView('mistakes')} className="flex flex-col items-center gap-1 text-slate-500 hover:text-slate-300 transition-all">
            <History className="w-6 h-6" />
            <span className="text-[9px] font-mono font-bold tracking-widest">LOGS</span>
          </button>
          <button onClick={() => setView('custom')} className="flex flex-col items-center gap-1 text-purple-400 neon-text transition-all">
            <PlusCircle className="w-6 h-6" />
            <span className="text-[9px] font-mono font-bold tracking-widest">FORGE</span>
          </button>
        </nav>
      </div>
    );
  }

  return null;
};

export default App;
