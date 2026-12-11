import React, { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { LucideIcon } from 'lucide-react';
import {
  BarChart3,
  BookOpenCheck,
  Database,
  FileSearch,
  FileSpreadsheet,
  FileText,
  FolderPlus,
  GitCompare,
  Image as ImageIcon,
  LayoutDashboard,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  X,
} from 'lucide-react';
import type { Conversation, NavPage } from '../types/documind';

interface SidebarProps {
  activePage: NavPage;
  onNavigate: (page: NavPage) => void;
  onNewWorkspace: () => void;
  recentConversations: Conversation[];
  activeConversationId: string | null;
  onSelectConversation: (convId: string) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  documentCount: number;
  reportCount: number;
}

interface NavGroup {
  title: string;
  items: Array<{
    id: NavPage;
    label: string;
    icon: LucideIcon;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Workspace',
    items: [
      { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
      { id: 'documents', label: 'Documents', icon: FileText },
      { id: 'assistant', label: 'Assistant', icon: MessageSquare },
      { id: 'search', label: 'Search', icon: FileSearch },
    ],
  },
  {
    title: 'Analysis',
    items: [
      { id: 'summarize', label: 'Summarize', icon: BookOpenCheck },
      { id: 'compare', label: 'Compare', icon: GitCompare },
      { id: 'extract', label: 'Extract', icon: Database },
      { id: 'multimodal', label: 'Visual', icon: ImageIcon },
    ],
  },
  {
    title: 'Studio',
    items: [
      { id: 'reports', label: 'Reports', icon: FileSpreadsheet },
      { id: 'analytics', label: 'Analytics', icon: BarChart3 },
      { id: 'settings', label: 'Settings', icon: Settings },
    ],
  },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activePage,
  onNavigate,
  onNewWorkspace,
  recentConversations,
  activeConversationId,
  onSelectConversation,
  mobileOpen,
  onCloseMobile,
  documentCount,
  reportCount,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const reduceMotion = useReducedMotion();

  const renderSidebarBody = (isMobile: boolean) => {
    const isMini = collapsed && !isMobile;
    return (
      <aside
        className={`index-navigation flex h-full flex-col select-none border-r border-[#263752] bg-[#101b2f] text-slate-100 ${
          isMini ? 'w-16' : 'w-56'
        }`}
      >
        {/* Wordmark */}
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-white/10 px-3">
          <button
            type="button"
            onClick={() => {
              onNavigate('dashboard');
              onCloseMobile();
            }}
            aria-label="DocuMind overview"
            className="flex min-w-0 cursor-pointer items-center gap-2 rounded-md text-left"
          >
            <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-sky-400 font-display text-sm font-semibold text-slate-950">
              D
            </span>
            {!isMini && (
              <span className="truncate font-display text-sm font-semibold text-white">
                DocuMind
              </span>
            )}
          </button>

          {isMobile ? (
            <button
              type="button"
              onClick={onCloseMobile}
              autoFocus
              className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-sm text-slate-300 hover:bg-white/10 hover:text-white"
              aria-label="Close navigation menu"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-sm text-slate-300 hover:bg-white/10 hover:text-white"
              title={isMini ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label={isMini ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {isMini ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>
          )}
        </div>

        {/* New workspace */}
        <div className="shrink-0 px-2 py-3">
          <button
            type="button"
            onClick={() => {
              onNewWorkspace();
              onCloseMobile();
            }}
            title="New Workspace"
            className={`w-full flex items-center ${
              isMini ? 'justify-center px-2' : 'justify-start px-3'
            } min-h-9 gap-2 rounded-md border border-slate-500 bg-[#1b2b45] text-xs font-medium whitespace-nowrap text-white hover:bg-[#273c5c] cursor-pointer`}
          >
            <FolderPlus className="size-4 shrink-0 text-sky-300" />
            {!isMini && <span>New Workspace</span>}
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-4 overflow-y-auto px-2 py-1" aria-label="Primary">
          {NAV_GROUPS.map((group) => (
            <div key={group.title} className="space-y-0.5">
              {!isMini && (
                <div className="px-3 pb-1 text-xs font-medium text-slate-400">
                  {group.title}
                </div>
              )}
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = activePage === item.id;
                const count =
                  item.id === 'documents' && documentCount > 0
                    ? documentCount
                    : item.id === 'reports' && reportCount > 0
                      ? reportCount
                      : null;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onNavigate(item.id);
                      onCloseMobile();
                    }}
                    title={isMini ? item.label : undefined}
                    aria-label={item.label}
                    aria-current={isActive ? 'page' : undefined}
                    className={`relative w-full flex items-center ${
                      isMini ? 'justify-center px-2' : 'justify-between px-3'
                    } min-h-9 rounded-md text-sm font-medium whitespace-nowrap cursor-pointer ${
                      isActive
                        ? 'text-white'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId={isMobile ? 'sidebar-active-mobile' : 'sidebar-active-desktop'}
                        transition={{ duration: reduceMotion ? 0 : 0.16, ease: 'easeOut' }}
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-md border-l-2 border-sky-400 bg-[#223653]"
                      />
                    )}
                    <span className="relative z-10 flex items-center gap-2 min-w-0">
                      <Icon className="size-4 shrink-0" strokeWidth={1.5} />
                      {!isMini && <span className="truncate">{item.label}</span>}
                    </span>
                    {!isMini && count !== null && (
                      <span className="relative z-10 font-mono text-[11px] text-slate-300 tabular-nums">
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}

          {/* Recent conversations */}
          {!isMini && recentConversations.length > 0 && (
            <div className="border-t border-white/10 pt-3">
              <div className="px-3 pb-1 text-xs font-medium text-slate-400">
                Recent
              </div>
              <div className="space-y-0.5">
                {recentConversations.slice(0, 5).map((conv) => {
                  const selected = activePage === 'assistant' && activeConversationId === conv.id;
                  return (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => {
                        onSelectConversation(conv.id);
                        onCloseMobile();
                      }}
                      className={`w-full min-h-8 rounded-md px-3 text-left text-xs truncate cursor-pointer ${
                        selected
                          ? 'bg-[#223653] text-white font-medium'
                          : 'text-slate-300 hover:bg-white/10 hover:text-white'
                      }`}
                      title={conv.title}
                    >
                      {conv.title}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </nav>
      </aside>
    );
  };

  return (
    <>
      <div className="hidden lg:block h-full shrink-0">{renderSidebarBody(false)}</div>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="index-fade fixed inset-0 bg-slate-950/55" onClick={onCloseMobile} />
          <div className="index-drawer relative z-10 h-full" onKeyDown={(event) => { if (event.key === 'Escape') onCloseMobile(); }}>{renderSidebarBody(true)}</div>
        </div>
      )}
    </>
  );
};
