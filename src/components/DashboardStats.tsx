import React, { useState } from 'react';
import { Client } from '../types';
import { Users, CalendarRange, TrendingUp, Sparkles, AlertCircle, ShieldAlert, Eye, EyeOff } from 'lucide-react';
import { canViewFinancials } from '../utils/roleUtils';

interface DashboardStatsProps {
  clients: Client[];
  userRole?: string;
}

export default function DashboardStats({ clients, userRole }: DashboardStatsProps) {
  const showMoney = canViewFinancials(userRole);
  const [showRevenueValue, setShowRevenueValue] = useState(false);
  const activeClients = clients.filter(c => c.status === 'active');
  const totalClientsCount = clients.length;
  const activeCount = activeClients.length;

  // 1. Calculate forecasted cleanings per week
  const getWeeklyFrequencyWeight = (freq: string) => {
    const num = parseInt(freq, 10);
    if (!isNaN(num)) {
      return num / 4.33; // average weeks per month
    }
    switch (freq) {
      case 'weekly': return 1.0;
      case 'bi-weekly': return 0.5;
      case 'monthly': return 0.23; // roughly 1/4.33
      case 'one-time': return 0.0;
      default: return 0.0;
    }
  };

  const cleaningsPerWeek = activeClients.reduce((sum, c) => {
    return sum + getWeeklyFrequencyWeight(c.frequency);
  }, 0);

  // 2. Calculate average standard pricing
  const averagePrice = activeCount > 0 
    ? Math.round(activeClients.reduce((sum, c) => sum + (c.pricePerClean || 0), 0) / activeCount)
    : 0;

  // 3. Estimate monthly recurring revenue (MRR) based on frequencies
  const getMonthlyCleans = (freq: string) => {
    const num = parseInt(freq, 10);
    if (!isNaN(num)) {
      return num;
    }
    switch (freq) {
      case 'weekly': return 4.33;
      case 'bi-weekly': return 2.16;
      case 'monthly': return 1.0;
      case 'one-time': return 0.0; // Trial, don't count recurring
      default: return 0.0;
    }
  };

  const estimatedMonthlyRevenue = Math.round(
    activeClients.reduce((sum, c) => {
      // If client paid upfront for multiple months (e.g. 3 months upfront), calculate monthly revenue from that payment
      if (c.lastPaymentAmount && c.lastPaymentCoveredMonths && Number(c.lastPaymentCoveredMonths) > 0) {
        return sum + Math.round(Number(c.lastPaymentAmount) / Number(c.lastPaymentCoveredMonths));
      }
      const cleans = getMonthlyCleans(c.frequency);
      return sum + (cleans * (c.pricePerClean || 0));
    }, 0)
  );

  // 4. Service Breakdown top list
  const gtcPercent = activeCount > 0
    ? Math.round((activeClients.filter(c => c.serviceType && c.serviceType.includes('GTC')).length / activeCount) * 100)
    : 0;

  const maintenanceCount = activeClients.filter(c => c.serviceType && c.serviceType.includes('MAINTENANCE')).length;

  return (
    <div id="stats-dashboard-row" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {/* Bento Stat Card 1: Active Accounts */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow">
        <div className="flex justify-between items-start">
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
            Active Accounts
          </p>
          <span className="text-[10px] bg-blue-50 text-blue-700 px-2 py-0.5 rounded font-semibold">CRM Active</span>
        </div>
        <div className="mt-4 flex items-baseline gap-2">
          <span className="text-4xl font-light tracking-tight text-slate-900">
            {activeCount}
          </span>
          <span className="text-xs text-slate-400 font-medium">
            / {totalClientsCount} total listed
          </span>
        </div>
        <div className="mt-4 space-y-1">
          <div className="w-full bg-slate-100 rounded-full h-1.5">
            <div
              className="bg-blue-600 h-1.5 rounded-full transition-all duration-500"
              style={{ width: `${totalClientsCount > 0 ? (activeCount / totalClientsCount) * 100 : 0}%` }}
            ></div>
          </div>
          <p className="text-[10px] text-slate-400 font-medium pt-1">
            {totalClientsCount > 0 ? `${Math.round((activeCount / totalClientsCount)*100)}% active subscription rate` : 'No accounts registered'}
          </p>
        </div>
      </div>

      {/* Bento Stat Card 2: Projected Monthly Revenue (Implements the dark premium card look from Bento instructions!) */}
      <div className="bg-slate-900 rounded-2xl p-6 text-white flex flex-col justify-between hover:scale-[1.01] transition-transform">
        <div className="flex justify-between items-start">
          <p className="text-[10px] font-bold uppercase tracking-widest text-blue-400 opacity-80">
            Onboarding Revenue
          </p>
          <div className="flex items-center gap-2">
            {showMoney && (
              <button
                onClick={() => setShowRevenueValue(!showRevenueValue)}
                className="px-2 py-0.5 bg-blue-600 hover:bg-blue-500 text-white text-[10px] font-bold uppercase tracking-wider rounded transition flex items-center gap-1 cursor-pointer"
              >
                {showRevenueValue ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                <span>{showRevenueValue ? 'Hide' : 'Show'}</span>
              </button>
            )}
            <span className="text-[10px] bg-blue-500/20 text-blue-300 px-2 py-0.5 rounded font-mono font-medium">MRR EST</span>
          </div>
        </div>
        <div className="mt-4 space-y-1">
          <div className="flex justify-between items-end">
            <span className="text-4xl font-light tracking-tight text-white leading-none">
              {showMoney ? (
                showRevenueValue ? (
                  <>
                    {estimatedMonthlyRevenue.toLocaleString()} <span className="text-sm font-bold text-blue-400 select-none">د.إ</span>
                  </>
                ) : (
                  <span className="text-xl font-mono text-slate-400 tracking-wider">••••••••</span>
                )
              ) : (
                <span className="text-2xl font-mono text-slate-400 font-bold flex items-center gap-2">
                  <ShieldAlert className="w-5 h-5 text-amber-400" />
                  Restricted
                </span>
              )}
            </span>
            <span className="text-xs text-green-400 font-bold mb-1 flex items-center gap-0.5">
              <TrendingUp className="w-3 h-3" />
              Active
            </span>
          </div>
          <p className="text-xs text-slate-400 mt-2 leading-relaxed">
            {showMoney
              ? (showRevenueValue ? 'Recurring contract revenue generated automatically from current frequency rates.' : 'Click "Show" to reveal confidential onboarding revenue.')
              : 'Financial metric view restricted to authorized managerial and accounting roles.'}
          </p>
        </div>
      </div>

      {/* Bento Stat Card 3: Workload output */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow">
        <div className="flex justify-between items-start">
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
            Workload Capacity
          </p>
          <span className="text-[10px] bg-sky-50 text-sky-700 px-2 py-0.5 rounded font-semibold">Weekly Load</span>
        </div>
        <div className="mt-4">
          <div className="flex items-baseline gap-1.5">
            <span className="text-4xl font-light tracking-tight text-slate-900">
              {cleaningsPerWeek.toFixed(1)}
            </span>
            <span className="text-xs text-slate-400 font-medium">
              cleans / week
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-2.5">
            {activeCount === 0 ? 'No cleanings scheduled currently' : `Approximately ${Math.round(cleaningsPerWeek * 4.33)} monthly service visits.`}
          </p>
        </div>
      </div>

      {/* Bento Stat Card 4: Service Mix */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-col justify-between hover:shadow-md transition-shadow">
        <div className="flex justify-between items-start">
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
            Tier Performance
          </p>
          <span className="text-[10px] bg-amber-50 text-amber-700 px-2 py-0.5 rounded font-semibold">Premium mix</span>
        </div>
        <div className="mt-4">
          <div className="flex items-baseline gap-1.5">
            <span className="text-4xl font-light tracking-tight text-slate-900">
              {gtcPercent}%
            </span>
            <span className="text-xs text-slate-400 font-medium">
              GTC Coverage
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-2.5">
            {maintenanceCount === 0 ? 'No maintenance contracts active.' : `${maintenanceCount} maintenance services in cycle.`}
          </p>
        </div>
      </div>
    </div>
  );
}

