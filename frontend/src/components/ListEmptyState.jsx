import React from 'react';
import { Button, Empty } from 'antd';

const ListEmptyState = ({ title, description, actionLabel, onAction }) => (
  <Empty
    image={Empty.PRESENTED_IMAGE_SIMPLE}
    description={
      <div>
        <p className="font-medium text-gray-800 dark:text-gray-100">{title}</p>
        <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">{description}</p>
      </div>
    }
  >
    {actionLabel && onAction && (
      <Button type="primary" onClick={onAction}>{actionLabel}</Button>
    )}
  </Empty>
);

export default ListEmptyState;
