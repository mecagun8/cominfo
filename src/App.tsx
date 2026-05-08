import React, { useEffect, useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Table as TableIcon, 
  Settings, 
  Search, 
  Sparkles,
  AlertCircle,
  ExternalLink,
  Users,
  Calendar,
  PlusCircle,
  Building2,
  Phone,
  Mail,
  MapPin,
  Clock,
  LayoutDashboard,
  Activity,
  UserPlus,
  ArrowUpRight,
  ArrowUpDown,
  LogIn,
  LogOut
} from 'lucide-react';
import { fetchGoogleSheet, SheetData } from '@/src/services/sheetService';
import { getSheetInsights } from '@/src/services/geminiService';
import { Card, CardHeader, CardTitle, CardContent, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogTrigger,
} from "@/components/ui/dialog";

// Firebase Imports
import { auth, db, loginWithGoogle } from '@/src/lib/firebase';
import { onAuthStateChanged, User, signOut } from 'firebase/auth';
import { 
  collection, 
  addDoc, 
  updateDoc, 
  doc, 
  query, 
  where, 
  onSnapshot, 
  serverTimestamp, 
  orderBy,
  Timestamp,
  setDoc
} from 'firebase/firestore';

const SPREADSHEET_ID = '1qkptxsFm9khFDJ0oZ0lE_BR3KSbXNllG5xfB-x-4wfk';

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

type ViewType = 'DASHBOARD' | 'COMPANIES' | 'INPUT';

interface Company {
  id: string;
  name: string;
  industry: string;
  contactPerson: string;
  phone: string;
  email: string;
  status: 'Lead' | 'Active' | 'Churned';
  lastVisit: string;
  ownerId: string;
  createdAt: any;
  updatedAt?: any;
}

interface ActivityLog {
  id: string;
  companyId: string;
  date: string;
  type: 'Meeting' | 'Call' | 'Email';
  notes: string;
  author: string;
  ownerId: string;
  createdAt: any;
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [currentView, setCurrentView] = useState<ViewType>('DASHBOARD');
  const [data, setData] = useState<SheetData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCompanyId, setSelectedCompanyId] = useState<string | null>(null);
  const [logSortOrder, setLogSortOrder] = useState<'desc' | 'asc'>('desc');

  // Firestore State
  const [companies, setCompanies] = useState<Company[]>([]);
  const [activities, setActivities] = useState<ActivityLog[]>([]);

  // Auth Listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthLoading(false);
    });
    return () => unsubscribe();
  }, []);

  // Data Synchronizers
  useEffect(() => {
    if (!user) {
      setCompanies([]);
      setActivities([]);
      return;
    }

    loadSheetData();

    // Sync Companies
    const qCompanies = query(
      collection(db, 'companies'),
      where('ownerId', '==', user.uid)
    );

    const unsubCompanies = onSnapshot(qCompanies, (snapshot) => {
      const companyList = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as Company[];
      setCompanies(companyList);
    }, (err) => {
      handleFirestoreError(err, OperationType.LIST, 'companies');
    });

    return () => {
      unsubCompanies();
    };
  }, [user]);

  // Sync Activities (Nested under selected company for performance/simplicity in this view)
  useEffect(() => {
    if (!user || !selectedCompanyId) {
      setActivities([]);
      return;
    }

    const qActivities = query(
      collection(db, 'companies', selectedCompanyId, 'activities'),
      where('ownerId', '==', user.uid)
    );

    const unsubActivities = onSnapshot(qActivities, (snapshot) => {
      const activityList = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as ActivityLog[];
      setActivities(activityList);
    }, (err) => {
      handleFirestoreError(err, OperationType.LIST, `companies/${selectedCompanyId}/activities`);
    });

    return () => unsubActivities();
  }, [user, selectedCompanyId]);

  const loadSheetData = async () => {
    setLoading(true);
    try {
      const sheetData = await fetchGoogleSheet(SPREADSHEET_ID);
      setData(sheetData);
    } catch (err) {
      setError(err instanceof Error ? err.message : '데이터 로드 실패');
    } finally {
      setLoading(false);
    }
  };

  const handleAddCompany = async (newCompany: Omit<Company, 'id' | 'lastVisit' | 'ownerId' | 'createdAt' | 'updatedAt'>, skipNavigation = false) => {
    if (!user) return;
    
    const path = 'companies';
    try {
      await addDoc(collection(db, path), {
        ...newCompany,
        ownerId: user.uid,
        lastVisit: new Date().toISOString().split('T')[0],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (!skipNavigation) {
        setCurrentView('COMPANIES');
        setSearchTerm('');
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const handleBulkSync = async () => {
    if (!user || !data) return;
    
    setLoading(true);
    const headers = data.headers;
    const nameKey = headers.find(h => 
      h.toLowerCase().includes('company') || 
      h.toLowerCase().includes('name') || 
      h.includes('기업명') || 
      h.includes('고객사') ||
      h.includes('이름')
    ) || headers[0];

    const industryKey = headers.find(h => h.toLowerCase().includes('industry') || h.includes('산업') || h.includes('업종')) || '';
    const ownerKey = headers.find(h => h.toLowerCase().includes('owner') || h.includes('담당') || h.toLowerCase().includes('manager')) || '';

    const newRows = data.rows.filter(row => {
      const name = (row[nameKey] || '').trim();
      return name && !companies.some(c => c.name.trim().toLowerCase() === name.toLowerCase());
    });

    try {
      // Sync in batches or just sequential for simplicity
      for (const row of newRows.slice(0, 50)) { 
        await handleAddCompany({
          name: row[nameKey],
          industry: row[industryKey] || '기타',
          contactPerson: row[ownerKey] || '미지정',
          phone: '-',
          email: '-',
          status: 'Lead'
        }, true);
      }
    } catch (err) {
      console.error("Bulk sync error:", err);
    } finally {
      setLoading(false);
    }
  };

  const handleAddActivity = async (newLog: Omit<ActivityLog, 'id' | 'ownerId' | 'createdAt'>) => {
    if (!user) return;
    
    const path = `companies/${newLog.companyId}/activities`;
    try {
      await addDoc(collection(db, path), {
        ...newLog,
        ownerId: user.uid,
        createdAt: serverTimestamp(),
      });
      
      // Update company lastVisit
      const companyRef = doc(db, 'companies', newLog.companyId);
      await updateDoc(companyRef, {
        lastVisit: newLog.date,
        updatedAt: serverTimestamp()
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  };

  const filteredCompanies = useMemo(() => {
    return companies.filter(c => 
      c.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
      c.industry.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.contactPerson.toLowerCase().includes(searchTerm.toLowerCase())
    );
  }, [companies, searchTerm]);

  const selectedCompany = companies.find(c => c.id === selectedCompanyId);
  const companyLogs = useMemo(() => {
    return [...activities].sort((a, b) => {
      const comparison = a.date.localeCompare(b.date);
      return logSortOrder === 'desc' ? -comparison : comparison;
    });
  }, [activities, logSortOrder]);

  if (authLoading) {
    return (
      <div className="h-screen w-full flex items-center justify-center bg-slate-100">
        <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-indigo-600"></div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="h-screen w-full flex items-center justify-center bg-slate-100 p-6">
        <motion.div 
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="max-w-md w-full bg-white rounded-[40px] p-12 shadow-2xl text-center border border-white"
        >
          <div className="w-20 h-20 bg-indigo-600 text-white rounded-[24px] flex items-center justify-center mx-auto mb-8 shadow-2xl shadow-indigo-100 transform -rotate-3">
             <Building2 size={40} />
          </div>
          <h2 className="text-3xl font-black text-slate-900 tracking-tight uppercase mb-4">SheetLens CRM</h2>
          <p className="text-slate-500 font-medium leading-relaxed mb-10">
            기업 정보 관리 및 방문 기록을 동기화하려면 로그인이 필요합니다.
          </p>
          <Button 
            onClick={loginWithGoogle}
            className="w-full bg-indigo-600 hover:bg-slate-900 text-white h-16 rounded-2xl font-black text-xs uppercase tracking-[4px] shadow-xl shadow-indigo-100 transition-all"
          >
            <LogIn size={20} className="mr-3" /> Sign in with Google
          </Button>
        </motion.div>
      </div>
    );
  }


  return (
    <div className="h-screen flex flex-col bg-slate-100 text-slate-800 font-sans select-none overflow-hidden">
      {/* Header */}
      <header className="h-14 bg-white border-b border-slate-200 flex items-center justify-between px-6 shrink-0 z-50">
        <div className="flex items-center gap-4">
          <div className="w-8 h-8 bg-indigo-600 rounded flex items-center justify-center text-white font-bold text-lg shadow-lg shadow-indigo-100 ring-2 ring-indigo-50">S</div>
          <div>
            <h1 className="text-xs font-bold text-slate-900 leading-none">SheetLens Business</h1>
            <p className="text-[9px] text-slate-500 mt-0.5 uppercase tracking-widest font-bold opacity-60">Geometric Enterprise v2.0</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={12} />
            <input 
              type="text" 
              placeholder="Search..." 
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-56 h-8 bg-slate-50 border border-slate-200 rounded px-3 pl-8 text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500 text-slate-600 transition-all font-medium"
            />
          </div>
          <button 
            onClick={() => signOut(auth)}
            className="h-8 w-8 bg-slate-50 border border-slate-200 rounded flex items-center justify-center hover:bg-slate-100 transition-colors text-slate-500"
          >
            <LogOut size={14} />
          </button>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        {/* Navigation Sidebar */}
        <aside className="w-56 bg-slate-50 border-r border-slate-200 p-4 flex flex-col gap-6 shrink-0">
          <div className="space-y-1">
            <p className="text-[9px] font-bold text-slate-400 uppercase mb-3 px-3 tracking-[2px]">Workspace</p>
            <NavButton 
              active={currentView === 'DASHBOARD'} 
              onClick={() => setCurrentView('DASHBOARD')}
              icon={<LayoutDashboard size={16} />}
              label="대시보드"
            />
            <NavButton 
              active={currentView === 'COMPANIES'} 
              onClick={() => setCurrentView('COMPANIES')}
              icon={<Building2 size={16} />}
              label="기업 정보 관리"
            />
            <NavButton 
              active={currentView === 'INPUT'} 
              onClick={() => setCurrentView('INPUT')}
              icon={<UserPlus size={16} />}
              label="신규 정보 등록"
            />
          </div>

          <div className="space-y-3 px-4 py-5 bg-white rounded-xl border border-slate-200 shadow-sm relative overflow-hidden group">
            <div className="absolute -right-3 -top-3 opacity-5 group-hover:scale-110 transition-transform">
              <Sparkles size={60} className="text-indigo-600" />
            </div>
            <h3 className="text-[10px] font-black text-slate-800 flex items-center gap-2 uppercase tracking-tight">
              <ArrowUpRight size={12} className="text-indigo-500" /> Insights
            </h3>
            <p className="text-[10px] text-slate-500 leading-relaxed font-medium">
              최근 활성 기업이 증가했습니다. IT 솔루션 타켓 전략을 추천합니다.
            </p>
          </div>

          <div className="mt-auto p-4 bg-indigo-600 rounded-xl text-white shadow-lg shadow-indigo-100 relative overflow-hidden group">
             <div className="absolute right-0 bottom-0 opacity-20 transform translate-x-4 translate-y-4">
                <Building2 size={80} />
             </div>
             <p className="text-[9px] font-bold opacity-70 uppercase tracking-widest mb-1">Engine Status</p>
             <div className="flex items-center gap-2 mb-2 font-black uppercase text-[10px] tracking-tight text-white">Active</div>
             <div className="w-full bg-white/20 h-1 rounded-full mb-2 overflow-hidden">
                <div className="bg-white h-full w-[85%] transition-all duration-1000" />
             </div>
             <p className="text-[9px] opacity-80 font-medium whitespace-nowrap overflow-hidden text-ellipsis">Syncing Cloud Records...</p>
          </div>
        </aside>

        {/* Content Area */}
        <main className="flex-1 overflow-hidden bg-white relative">
          <AnimatePresence mode="wait">
            {currentView === 'DASHBOARD' && (
              <motion.div 
                key="dashboard"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="h-full flex flex-col"
              >
                <div className="p-6 border-b border-slate-100 flex justify-between items-end">
                   <div>
                     <h2 className="text-xl font-black tracking-tight text-slate-900 uppercase">Dashboard</h2>
                     <p className="text-[11px] text-slate-500 mt-1 font-medium">Sheet records & AI analytics</p>
                   </div>
                   <div className="flex gap-2">
                      <Button 
                         variant="ghost" 
                         size="sm" 
                         className="bg-indigo-50 text-indigo-600 rounded-full px-4 text-[10px] font-black uppercase tracking-wider hover:bg-indigo-600 hover:text-white transition-all shadow-sm h-8" 
                         onClick={handleBulkSync}
                         disabled={loading || !data}
                      >
                         <Sparkles size={11} className="mr-1.5" /> Auto-Sync
                      </Button>
                      <Button variant="outline" size="sm" className="bg-slate-50 border-slate-200 rounded-full px-4 text-[10px] font-bold uppercase tracking-wider h-8" onClick={loadSheetData}>
                         <Activity size={11} className="mr-1.5" /> Refresh
                      </Button>
                   </div>
                </div>
                
                 <ScrollArea className="flex-1 p-6">
                   <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
                     <StatsCard title="Entities" value={data?.rows.length || 0} trend="+12%" icon={<Building2 size={20} />} />
                     <StatsCard title="Logs" value="28" trend="+5" icon={<Calendar size={20} />} />
                     <StatsCard title="Leads" value={companies.filter(c => c.status === 'Lead').length} trend="OK" icon={<Users size={20} />} />
                   </div>

                   {error && (
                      <div className="mb-6 p-3 bg-rose-50 border border-rose-100 rounded-xl flex items-center gap-3 text-rose-600">
                        <AlertCircle size={14} />
                        <div className="text-[10px] font-bold uppercase tracking-tight flex-1">{error}</div>
                        <Button 
                          variant="outline" 
                          size="sm" 
                          className="h-7 text-[9px] px-3 bg-white border-rose-200 text-rose-600 hover:bg-rose-600 hover:text-white rounded-lg font-black uppercase tracking-wider"
                          onClick={loadSheetData}
                        >
                          Retry Sync
                        </Button>
                      </div>
                    )}

                   <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                     <Table className="w-full">
                       <TableHeader className="bg-slate-50/80 border-b border-slate-200">
                         <TableRow className="hover:bg-transparent">
                            <TableHead className="text-[10px] font-black text-slate-400 uppercase tracking-widest h-10 px-6 w-16">Sync</TableHead>
                            {data?.headers.slice(0, 8).map(h => (
                              <TableHead key={h} className="text-[10px] font-black text-slate-400 uppercase tracking-widest h-10 px-6 whitespace-nowrap">{h}</TableHead>
                            ))}
                         </TableRow>
                       </TableHeader>
                       <TableBody>
                          {loading ? (
                            Array(8).fill(0).map((_, i) => (
                              <TableRow key={i}>
                                 <TableCell className="px-6 py-3"><Skeleton className="h-4 w-4 bg-slate-50 rounded" /></TableCell>
                                 {Array(5).fill(0).map((_, j) => <TableCell key={j} className="px-6 py-3"><Skeleton className="h-4 w-full bg-slate-50" /></TableCell>)}
                              </TableRow>
                            ))
                          ) : !data || data.rows.length === 0 ? (
                            <TableRow>
                               <TableCell colSpan={9} className="h-32 text-center text-slate-300 font-bold uppercase tracking-[4px] text-[10px] opacity-60 bg-slate-50/30">
                                  {loading ? 'Synchronizing Engine...' : 'No Spreadsheet Data Detected'}
                               </TableCell>
                            </TableRow>
                          ) : (
                             data.rows.slice(0, 30).map((row, i) => {
                               const nameKey = data.headers.find(h => 
                                 h.toLowerCase().includes('company') || 
                                 h.toLowerCase().includes('name') || 
                                 h.includes('기업명') || 
                                 h.includes('고객사') ||
                                 h.includes('이름')
                               ) || data.headers[0];

                               const industryKey = data.headers.find(h => h.toLowerCase().includes('industry') || h.includes('산업') || h.includes('업종')) || '';
                               const ownerKey = data.headers.find(h => h.toLowerCase().includes('owner') || h.includes('담당') || h.toLowerCase().includes('manager')) || '';
                               
                               const companyName = row[nameKey] || '';
                               const alreadyInCRM = companies.some(c => c.name.trim().toLowerCase() === companyName.trim().toLowerCase());

                               return (
                                 <TableRow key={i} className="hover:bg-slate-50/50 transition-all border-slate-50 group">
                                    <TableCell className="px-6 py-3">
                                       <Button 
                                         size="sm" 
                                         variant="ghost" 
                                         disabled={alreadyInCRM}
                                         className={`h-7 w-7 p-0 rounded-lg transition-all ${alreadyInCRM ? 'text-emerald-500 bg-emerald-50 opacity-100 cursor-default' : 'text-indigo-600 bg-indigo-50 hover:bg-indigo-600 hover:text-white'}`}
                                         onClick={() => {
                                           if (!alreadyInCRM) {
                                             handleAddCompany({
                                               name: companyName,
                                               industry: row[industryKey] || '기타',
                                               contactPerson: row[ownerKey] || '미지정',
                                               phone: '-',
                                               email: '-',
                                               status: 'Lead'
                                             }, true);
                                           }
                                         }}
                                       >
                                         {alreadyInCRM ? <Activity size={12} /> : <PlusCircle size={12} />}
                                       </Button>
                                    </TableCell>
                                    {data.headers.slice(0, 8).map(h => (
                                      <TableCell key={h} className="text-[11px] font-bold text-slate-600 px-6 py-3 group-hover:text-slate-900 transition-colors whitespace-nowrap overflow-hidden text-ellipsis max-w-[180px]">{row[h] || '-'}</TableCell>
                                    ))}
                                 </TableRow>
                               );
                             })
                           )}
                       </TableBody>
                     </Table>
                   </div>
                </ScrollArea>
              </motion.div>
            )}

            {currentView === 'COMPANIES' && (
              <motion.div 
                key="companies"
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="h-full flex overflow-hidden lg:flex-row flex-col"
              >
                {/* Left: Company List */}
                <div className="lg:w-[380px] w-full border-r border-slate-200 flex flex-col shrink-0 bg-slate-50/30">
                  <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-white/80 backdrop-blur sticky top-0 z-10">
                    <h2 className="text-lg font-black text-slate-900 uppercase tracking-tight">Records</h2>
                    <Button size="sm" className="bg-indigo-600 rounded-lg px-3 py-1.5 font-bold shadow-md hover:scale-105 transition-all text-[10px] h-8" onClick={() => setCurrentView('INPUT')}>
                      <PlusCircle size={12} className="mr-1.5" /> Add
                    </Button>
                  </div>
                  <ScrollArea className="flex-1">
                    <div className="p-4 space-y-3">
                      {companies.length === 0 && !loading && (
                        <div className="p-6 text-center bg-indigo-50/50 rounded-2xl border-2 border-dashed border-indigo-100">
                           <div className="w-12 h-12 bg-white rounded-xl flex items-center justify-center mx-auto mb-3 shadow-md">
                              <Sparkles size={20} className="text-indigo-400" />
                           </div>
                           <h4 className="text-xs font-black text-slate-900 uppercase tracking-tight mb-1">Sync Data</h4>
                           <p className="text-[10px] text-slate-500 font-medium leading-relaxed mb-4">
                              대시보드에서 기업 정보를 가져오세요.
                           </p>
                           <Button 
                              onClick={() => setCurrentView('DASHBOARD')}
                              className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-black text-[9px] uppercase tracking-widest h-10 rounded-lg shadow-md"
                           >
                              Dashboard
                           </Button>
                        </div>
                      )}
                      {filteredCompanies.length === 0 && companies.length > 0 ? (
                        <div className="text-center py-10 text-slate-400 font-medium text-xs">No results for "{searchTerm}"</div>
                      ) : (
                        filteredCompanies.map(company => (
                          <div 
                            key={company.id}
                            onClick={() => setSelectedCompanyId(company.id)}
                            className={`p-4 rounded-xl border transition-all cursor-pointer group relative overflow-hidden ${selectedCompanyId === company.id ? 'border-indigo-300 bg-white shadow-lg ring-1 ring-indigo-50 z-10 transform translate-x-1' : 'border-slate-100 bg-white/60 hover:bg-white hover:border-slate-300'}`}
                          >
                            {selectedCompanyId === company.id && <div className="absolute top-0 left-0 bottom-0 w-1 bg-indigo-500" />}
                            <div className="flex justify-between items-start mb-2">
                              <h3 className="font-bold text-slate-900 text-sm truncate pr-2">{company.name}</h3>
                              <Badge 
                                variant="outline" 
                                className={`text-[8px] font-black rounded uppercase px-1.5 py-0 ${
                                  company.status === 'Active' ? 'bg-indigo-50 text-indigo-600 border-indigo-100' : 
                                  company.status === 'Lead' ? 'bg-amber-50 text-amber-600 border-amber-100' : 
                                  'bg-slate-50 text-slate-400 border-slate-100'
                                }`}
                              >
                                {company.status}
                              </Badge>
                            </div>
                            <div className="flex items-center gap-3 text-[10px] text-slate-500 font-bold uppercase tracking-tight">
                               <span className="flex items-center gap-1"><Building2 size={11} className="text-slate-300" /> {company.industry}</span>
                               <span className="flex items-center gap-1"><Clock size={11} className="text-slate-300" /> {company.lastVisit}</span>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </ScrollArea>
                </div>

                {/* Right: Detail & Logs */}
                <div className="flex-1 bg-white overflow-hidden flex flex-col relative">
                  {selectedCompany ? (
                    <div className="flex flex-col h-full bg-white">
                       <div className="p-6 border-b border-slate-100 shrink-0 bg-white z-10 shadow-sm shadow-slate-50">
                          <div className="flex lg:flex-row flex-col justify-between items-start gap-4 lg:items-center mb-6">
                            <div>
                              <div className="flex items-center gap-3 mb-1">
                                <h2 className="text-2xl font-black tracking-tight text-slate-900">{selectedCompany.name}</h2>
                                <Badge className="bg-indigo-600 text-white border-none py-0.5 px-2 text-[9px] font-black uppercase tracking-widest">Premium</Badge>
                              </div>
                              <p className="text-slate-400 font-bold text-[10px] flex items-center gap-2 uppercase tracking-widest"><MapPin size={12} className="text-indigo-400" /> HQ South Korea</p>
                            </div>
                            <div className="flex gap-2">
                               <Button variant="outline" className="rounded-lg h-9 w-9 p-0 border-slate-200"><Settings size={16} className="text-slate-400" /></Button>
                               <Button className="bg-slate-900 text-white rounded-lg px-6 h-9 font-black uppercase text-[10px] tracking-widest shadow-lg shadow-slate-200 hover:bg-black transition-all">Edit</Button>
                            </div>
                          </div>
                          
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                             <DetailItem icon={<Users size={14} />} label="Contact" value={selectedCompany.contactPerson} />
                             <DetailItem icon={<Phone size={14} />} label="Phone" value={selectedCompany.phone} />
                             <DetailItem icon={<Mail size={14} />} label="Email" value={selectedCompany.email} />
                          </div>
                       </div>

                       <div className="flex-1 overflow-hidden relative">
                         <div className="p-6 h-full flex flex-col">
                            <div className="flex justify-between items-center mb-6">
                               <div className="flex items-center gap-4">
                                 <h3 className="text-lg font-black text-slate-900 flex items-center gap-2 uppercase tracking-tighter">
                                    <Activity size={18} className="text-indigo-500" /> Timeline
                                 </h3>
                                 <Button 
                                    variant="ghost" 
                                    size="sm" 
                                    onClick={() => setLogSortOrder(prev => prev === 'desc' ? 'asc' : 'desc')}
                                    className="h-7 px-2 text-[9px] font-black uppercase text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg flex items-center gap-1.5 tracking-wider"
                                 >
                                    <ArrowUpDown size={10} />
                                    {logSortOrder === 'desc' ? 'Newest' : 'Oldest'}
                                 </Button>
                               </div>
                               <Dialog>
                                 <DialogTrigger render={<Button size="sm" variant="outline" className="rounded-lg h-8 border-slate-200 text-slate-900 hover:bg-slate-50 font-bold px-4 text-[10px] uppercase tracking-widest">Add Log</Button>} />
                                 <DialogContent className="max-w-md bg-white p-0 overflow-hidden rounded-2xl border-none shadow-xl ring-1 ring-slate-100">
                                    <ActivityForm companyId={selectedCompany.id} onComplete={(log) => {
                                      handleAddActivity(log);
                                    }} />
                                 </DialogContent>
                               </Dialog>
                            </div>
                            
                            <ScrollArea className="flex-1 pr-6">
                               <div className="space-y-6 relative ml-4 border-l-2 border-slate-100 pl-8 pb-10 mt-2">
                                  {companyLogs.length === 0 ? (
                                    <div className="text-center py-20 text-slate-300 font-bold text-xl opacity-20 uppercase tracking-[10px]">No History Trace</div>
                                  ) : (
                                    companyLogs.map((log) => (
                                      <div key={log.id} className="relative group/log">
                                         <div className="absolute -left-[54px] top-1 w-6 h-6 rounded border-2 border-white bg-indigo-500 shadow-xl shadow-indigo-100 z-10 flex items-center justify-center transition-transform group-hover/log:scale-125">
                                            {log.type === 'Meeting' ? <Users size={10} className="text-white" /> : log.type === 'Call' ? <Phone size={10} className="text-white" /> : <Mail size={10} className="text-white" />}
                                         </div>
                                         <div className="mb-3 flex lg:flex-row flex-col lg:items-center gap-3">
                                            <div className="flex items-center gap-2">
                                               <span className="text-sm font-black text-slate-900 tracking-tighter">{log.date}</span>
                                               <Badge variant="outline" className="text-[9px] font-black uppercase py-0.5 px-2 bg-indigo-50/50 border-indigo-100 text-indigo-500">{log.type}</Badge>
                                            </div>
                                            <span className="text-[10px] text-slate-400 font-bold uppercase tracking-widest bg-slate-50 px-2 py-0.5 rounded border border-slate-100">
                                               담당자: <span className="text-indigo-600">{log.author}</span>
                                            </span>
                                         </div>
                                         <div className="text-sm text-slate-600 font-medium leading-relaxed bg-white p-6 rounded-2xl border border-slate-100 shadow-sm transition-all hover:shadow-md hover:border-slate-200 relative">
                                            <div className="absolute -left-2 top-4 w-4 h-4 bg-white border-l border-t border-slate-100 rotate-45" />
                                            {log.notes}
                                            <div className="mt-4 pt-4 border-t border-slate-50 flex justify-between items-center">
                                               <span className="text-[10px] text-slate-400 font-bold">Author: {log.author}</span>
                                               <Button variant="ghost" size="sm" className="h-6 text-[10px] font-bold text-indigo-600 hover:bg-transparent p-0">Details →</Button>
                                            </div>
                                         </div>
                                      </div>
                                    ))
                                  )}
                               </div>
                            </ScrollArea>
                         </div>
                       </div>
                    </div>
                  ) : (
                    <div className="flex-1 flex flex-col items-center justify-center p-20 text-center relative overflow-hidden bg-slate-50/30">
                       <div className="absolute inset-0 z-0 flex items-center justify-center opacity-[0.03]">
                          <Building2 size={600} strokeWidth={1} />
                       </div>
                       <div className="relative z-10 max-w-sm">
                          <div className="w-24 h-24 bg-white rounded-3xl shadow-xl flex items-center justify-center mx-auto mb-8 border border-slate-100 animate-bounce duration-[2000ms]">
                            <TableIcon size={32} className="text-indigo-200" />
                          </div>
                          <h3 className="text-2xl font-black text-slate-400 leading-tight uppercase tracking-widest mb-4">Sync Initialized</h3>
                          <p className="text-sm text-slate-400 font-medium leading-relaxed">
                            기업 정보를 관리하기 위해 왼쪽 목록에서 항목을 선택하시거나 신규 데이터를 등록해 주세요.
                          </p>
                       </div>
                    </div>
                  )}
                </div>
              </motion.div>
            )}

            {currentView === 'INPUT' && (
              <motion.div 
                key="input"
                initial={{ opacity: 0, y: 30 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -30 }}
                className="h-full flex flex-col p-12 bg-slate-100/50 items-center justify-center overflow-y-auto"
              >
                <div className="max-w-md w-full">
                  <div className="bg-white rounded-3xl p-8 shadow-xl border border-white">
                     <div className="text-center mb-10">
                        <div className="w-16 h-16 bg-indigo-600 text-white rounded-2xl flex items-center justify-center mx-auto mb-5 shadow-lg shadow-indigo-200 transform -rotate-2">
                           <UserPlus size={32} />
                        </div>
                        <h2 className="text-2xl font-black text-slate-900 tracking-tight uppercase mb-1">Onboarding</h2>
                        <p className="text-slate-400 font-bold text-[10px] uppercase tracking-widest">Connect new partners to Engine</p>
                     </div>
                     
                     <CompanyForm onSubmit={handleAddCompany} />
                  </div>
                  
                  <div className="mt-8 text-center text-slate-400 text-[10px] font-black uppercase tracking-[4px] opacity-40">
                     Data encrypted via AES-256 Protocol
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>

      <footer className="h-10 bg-slate-100 border-t border-slate-200 text-slate-400 flex items-center px-6 justify-between text-[10px] font-black tracking-widest uppercase shrink-0">
         <div className="flex items-center gap-6">
            <span className="flex items-center gap-2"><div className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-pulse" /> CORE-SERVICE: GREEN</span>
            <span>Uptime: 99.9%</span>
         </div>
         <div>© 2026 GEOMETRIC CRM • ALL RIGHTS RESERVED</div>
      </footer>
    </div>
  );
}

// Sub-components
function NavButton({ active, icon, label, onClick }: { active: boolean, icon: React.ReactNode, label: string, onClick: () => void }) {
  return (
    <button 
      onClick={onClick}
      className={`w-full flex items-center gap-5 px-5 py-4 rounded-2xl font-black text-xs uppercase tracking-widest transition-all group relative border ${active ? 'bg-white text-indigo-600 shadow-2xl shadow-indigo-100/50 border-white z-10 transform scale-105' : 'text-slate-400 hover:bg-slate-200/50 border-transparent'}`}
    >
      <span className={`${active ? 'text-indigo-500' : 'text-slate-300 group-hover:text-slate-500'} transition-colors`}>
        {icon}
      </span>
      {label}
      {active && <div className="absolute right-4 w-1.5 h-1.5 rounded-full bg-indigo-500" />}
    </button>
  );
}

function StatsCard({ title, value, trend, icon }: { title: string, value: string | number, trend: string, icon: React.ReactNode }) {
  return (
    <Card className="border-none shadow-md bg-white p-5 overflow-hidden relative group rounded-xl">
       <div className="absolute -right-4 -bottom-4 text-slate-50 group-hover:scale-110 group-hover:text-indigo-50/50 transition-all duration-700 ease-in-out">
          {icon}
       </div>
       <p className="text-[9px] font-black text-slate-400 uppercase tracking-[2px] mb-1">{title}</p>
       <h3 className="text-3xl font-black text-slate-900 mb-1 tracking-tighter">{value}</h3>
       <div className="flex items-center gap-2">
         <div className={`text-[9px] font-black px-1.5 py-0.5 rounded uppercase ${trend.includes('+') ? 'bg-emerald-50 text-emerald-500' : 'bg-slate-50 text-slate-400'}`}>
            {trend}
         </div>
         <span className="text-[9px] text-slate-400 font-bold uppercase tracking-wider">vs Last Period</span>
       </div>
    </Card>
  );
}

function DetailItem({ icon, label, value }: { icon: React.ReactNode, label: string, value: string }) {
  return (
    <div className="space-y-1.5 p-3 bg-slate-50/80 rounded-xl border border-slate-100 hover:border-indigo-200 hover:bg-white transition-all group cursor-default shadow-sm">
       <div className="flex items-center gap-2 text-[8px] font-black text-slate-400 uppercase tracking-widest group-hover:text-indigo-500 transition-colors">
          {icon} {label}
       </div>
       <p className="text-xs font-black text-slate-800 break-all">{value || '---'}</p>
    </div>
  );
}

function CompanyForm({ onSubmit }: { onSubmit: (data: Omit<Company, 'id' | 'lastVisit'>) => void }) {
  const [formData, setFormData] = useState({
    name: '',
    industry: '제조업',
    contactPerson: '',
    phone: '',
    email: '',
    status: 'Lead' as const
  });

  return (
    <div className="space-y-5">
       <div className="grid grid-cols-2 gap-4">
          <div className="space-y-2">
            <label className="text-[9px] font-black text-slate-400 uppercase tracking-[1.5px]">Registration Name</label>
            <Input 
              placeholder="e.g., (주) 미래기술" 
              className="rounded-xl border-slate-200 h-10 px-4 text-xs font-bold focus:ring-2 focus:ring-indigo-50 transition-all" 
              value={formData.name}
              onChange={e => setFormData({...formData, name: e.target.value})}
            />
          </div>
          <div className="space-y-2">
            <label className="text-[9px] font-black text-slate-400 uppercase tracking-[1.5px]">Vertical Sector</label>
            <Select value={formData.industry} onValueChange={val => setFormData({...formData, industry: val})}>
              <SelectTrigger className="rounded-xl border-slate-200 h-10 px-4 text-xs font-bold bg-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-white rounded-lg border-slate-100 shadow-xl p-1">
                <SelectItem value="제조업" className="rounded-lg py-2 font-bold text-[10px] uppercase">제조업 / Industrial</SelectItem>
                <SelectItem value="IT/소프트웨어" className="rounded-lg py-3 font-bold text-xs uppercase">IT / Software</SelectItem>
                <SelectItem value="유통/물류" className="rounded-lg py-3 font-bold text-xs uppercase">Distribution</SelectItem>
                <SelectItem value="금융/핀테크" className="rounded-lg py-3 font-bold text-xs uppercase">Finance / Fintech</SelectItem>
                <SelectItem value="기타" className="rounded-lg py-3 font-bold text-xs uppercase">Other Sectors</SelectItem>
              </SelectContent>
            </Select>
          </div>
       </div>

       <div className="grid grid-cols-2 gap-6">
          <div className="space-y-3">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-[2px]">Account Manager</label>
            <Input 
              placeholder="Full Name" 
              className="rounded-2xl border-slate-200 h-14 px-5 text-sm font-bold"
              value={formData.contactPerson}
              onChange={e => setFormData({...formData, contactPerson: e.target.value})}
            />
          </div>
          <div className="space-y-3">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-[2px]">Onboarding Stage</label>
            <Select value={formData.status} onValueChange={val => setFormData({...formData, status: val as any})}>
              <SelectTrigger className="rounded-2xl border-slate-200 h-14 px-5 text-sm font-bold bg-white">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-white rounded-xl border-slate-100 shadow-2xl p-2">
                <SelectItem value="Lead" className="rounded-lg py-3 font-bold text-xs uppercase">Pipeline / Lead</SelectItem>
                <SelectItem value="Active" className="rounded-lg py-3 font-bold text-xs uppercase">Verified Agent</SelectItem>
                <SelectItem value="Churned" className="rounded-lg py-3 font-bold text-xs uppercase">Deactivated</SelectItem>
              </SelectContent>
            </Select>
          </div>
       </div>

       <div className="grid grid-cols-2 gap-6">
          <div className="space-y-3">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-[2px]">Direct Line</label>
            <Input 
              placeholder="+82 10-0000-0000" 
              className="rounded-2xl border-slate-200 h-14 px-5 text-sm font-bold"
              value={formData.phone}
              onChange={e => setFormData({...formData, phone: e.target.value})}
            />
          </div>
          <div className="space-y-3">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-[2px]">Secure Email</label>
            <Input 
              placeholder="auth@enterprise.com" 
              className="rounded-2xl border-slate-200 h-14 px-5 text-sm font-bold"
              value={formData.email}
              onChange={e => setFormData({...formData, email: e.target.value})}
            />
          </div>
       </div>

       <Button 
          className="w-full bg-indigo-600 hover:bg-slate-900 text-white rounded-[24px] h-20 font-black text-xl mt-8 shadow-2xl shadow-indigo-100 hover:shadow-slate-200 transition-all uppercase tracking-widest"
          onClick={() => onSubmit(formData)}
          disabled={!formData.name}
       >
          Authorize Integration
       </Button>
    </div>
  );
}

function ActivityForm({ companyId, onComplete }: { companyId: string, onComplete: (data: Omit<ActivityLog, 'id'>) => void }) {
  const [formData, setFormData] = useState({
    date: new Date().toISOString().split('T')[0],
    type: 'Meeting' as 'Meeting' | 'Call' | 'Email',
    notes: '',
    author: 'Admin 매니저'
  });

  return (
    <div className="flex flex-col">
       <div className="bg-indigo-600 p-8 text-white">
          <h2 className="text-2xl font-black tracking-tight uppercase mb-1">Log Activity</h2>
          <p className="text-[11px] font-bold opacity-70 tracking-widest uppercase">System Record Update Protocol</p>
       </div>
       
       <div className="p-8 space-y-6">
         <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Event Date</label>
              <Input 
                type="date" 
                value={formData.date} 
                onChange={e => setFormData({...formData, date: e.target.value})} 
                className="rounded-xl border-slate-200 h-12 font-bold"
              />
            </div>
            <div className="space-y-2">
              <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Protocol Type</label>
              <Select value={formData.type} onValueChange={val => setFormData({...formData, type: val as any})}>
                <SelectTrigger className="rounded-xl border-slate-200 h-12 bg-white font-bold text-xs uppercase">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-white border-slate-100 shadow-2xl">
                  <SelectItem value="Meeting">🏠 On-site Meeting</SelectItem>
                  <SelectItem value="Call">📞 Audio Session</SelectItem>
                  <SelectItem value="Email">📧 Secure Comms</SelectItem>
                </SelectContent>
              </Select>
            </div>
         </div>

         <div className="space-y-2">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Technical Briefing</label>
            <Textarea 
              placeholder="활동 내용을 상세히 기술하세요..." 
              className="min-h-[140px] rounded-2xl border-slate-200 focus:ring-4 focus:ring-indigo-50 transition-all font-medium py-4 px-5 text-sm"
              value={formData.notes}
              onChange={e => setFormData({...formData, notes: e.target.value})}
            />
         </div>

         <Button 
            className="w-full bg-slate-900 hover:bg-indigo-600 text-white rounded-2xl h-14 font-black uppercase text-xs tracking-[4px] shadow-xl shadow-slate-100 transition-all"
            onClick={() => onComplete({ ...formData, companyId })}
            disabled={!formData.notes}
         >
            Commit Log
         </Button>
       </div>
    </div>
  );
}
