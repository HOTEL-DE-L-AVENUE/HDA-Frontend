import type { FC } from 'react';
import { useNavigate } from 'react-router-dom';
import { StockTransfersModal } from './StockPage';

const TransferRequestsPage: FC = () => {
  const navigate = useNavigate();

  return (
    <StockTransfersModal
      onClose={() => navigate('/stock')}
      onSaved={() => {}}
      onAddArticle={() => navigate('/stock')}
    />
  );
};

export default TransferRequestsPage;
