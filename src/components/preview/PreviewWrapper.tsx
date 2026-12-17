/**
 * Preview wrapper component for Contentful draft content.
 * Drafts open without an access code so the Contentful preview button works in one click.
 */

import { Helmet } from 'react-helmet-async';
import { Eye } from 'lucide-react';

interface PreviewWrapperProps {
  children: React.ReactNode;
}

export function PreviewWrapper({ children }: PreviewWrapperProps) {
  return (
    <div className="min-h-screen bg-background">
      <Helmet>
        <meta name="robots" content="noindex, nofollow" />
      </Helmet>

      {/* Preview Banner */}
      <div className="bg-warning/20 border-b border-warning/30 px-4 py-2">
        <div className="max-w-7xl mx-auto flex items-center gap-2 text-sm">
          <Eye className="h-4 w-4 text-warning-foreground" />
          <span className="font-medium text-warning-foreground">
            Preview Mode - Draft Content
          </span>
          <span className="text-warning-foreground/70">
            This content is not published yet
          </span>
        </div>
      </div>

      {/* Content */}
      <div>{children}</div>
    </div>
  );
}
