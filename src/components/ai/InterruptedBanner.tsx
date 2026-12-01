import React from 'react';
import { Alert, Button, Space } from '../ui';

export interface InterruptedBannerProps {
  message?: string;
  onContinue: () => void;
  onDiscard: () => void;
}

export const InterruptedBanner: React.FC<InterruptedBannerProps> = ({
  message: customMessage,
  onContinue,
  onDiscard,
}) => {
  const displayMsg = customMessage || 'Yêu cầu trước bị gián đoạn khi ứng dụng đóng.';

  return (
    <Alert
      type="warning"
      showIcon
      role="status"
      message={displayMsg}
      description="Không có yêu cầu cũ nào được tự động chạy lại. Gửi một tin mới để tiếp tục, hoặc bỏ qua thông báo này."
      action={
        <Space size="small">
          {/* "Tiếp tục" promised a resume that cannot happen: after a restart the draft is empty
              and there is no half transcript to stitch onto. The button only acknowledges. */}
          <Button size="small" type="primary" onClick={onContinue}>
            Đã hiểu
          </Button>
          <Button size="small" onClick={onDiscard}>
            Bỏ qua
          </Button>
        </Space>
      }
    />
  );
};
