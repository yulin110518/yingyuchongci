export type Difficulty = 'Beginner' | 'Intermediate' | 'Advanced';

export type GrammarPoint = 
  | 'Attributive Clause' 
  | 'Adverbial Clause' 
  | 'Non-finite Verbs' 
  | 'Conjunctions' 
  | 'Noun Clause' 
  | 'Prepositions'
  | 'Tense'
  | 'Passive Voice';

export interface Question {
  id: string;
  sentence: string; 
  options: string[];
  correctAnswer: string;
  explanation: string;
  grammarPoint: GrammarPoint;
  difficulty: Difficulty;
  example: string;
  commonMistake: string;
  isCustom?: boolean;
}

export interface StudyPlan {
  startDate: string;
  targetDate: string;
  totalDays: number;
  dailyGoalMinutes: number;
}

export interface DailyProgress {
  date: string;
  minutesSpent: number;
  questionsSolved: number;
  correctAnswers: number;
}

export interface Level {
  id: number;
  title: string;
  questions: Question[];
  isLocked: boolean;
  isCompleted: boolean;
  grade?: string;
  unit?: string;
  vocabulary?: string[];
}

export interface QuizState {
  currentLevelId: number;
  currentQuestionIndex: number;
  selectedAnswers: Record<string, string>;
  isSubmitted: Record<string, boolean>;
  score: number;
  hearts: number;
  mistakeIds: string[];
  customQuestions: Question[];
  timerEnabled: boolean;
  timeLeft: number;
}
