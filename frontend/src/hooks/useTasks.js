import { useCallback, useEffect, useState } from 'react';
import api, { getErrorMessage } from '../services/api.js';

export function useTasks(params) {
  const [tasks, setTasks] = useState([]);
  const [pagination, setPagination] = useState({
    page: params.page || 1,
    limit: params.limit || 10,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const fetchTasks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const query = {
        page: params.page || 1,
        limit: params.limit || 10,
        sort: params.sort || 'createdAt_desc',
      };
      if (params.search) query.search = params.search;
      if (params.status) query.status = params.status;
      if (params.priority) query.priority = params.priority;
      if (params.overdueOnly) query.overdueOnly = 'true';

      const res = await api.get('/api/tasks', { params: query });
      setTasks(res.data?.data || []);
      setPagination(
        res.data?.pagination || {
          page: query.page,
          limit: query.limit,
          total: 0,
          totalPages: 1,
        }
      );
    } catch (err) {
      setError(getErrorMessage(err, 'Failed to load tasks.'));
    } finally {
      setLoading(false);
    }
  }, [
    params.page,
    params.limit,
    params.search,
    params.status,
    params.priority,
    params.sort,
    params.overdueOnly,
  ]);

  useEffect(() => {
    fetchTasks();
  }, [fetchTasks]);

  const createTask = useCallback(async (payload) => {
    const res = await api.post('/api/tasks', payload);
    return res.data?.data;
  }, []);

  const updateTask = useCallback(async (id, payload) => {
    const res = await api.patch(`/api/tasks/${id}`, payload);
    return res.data?.data;
  }, []);

  const deleteTask = useCallback(async (id) => {
    await api.delete(`/api/tasks/${id}`);
  }, []);

  return {
    tasks,
    pagination,
    loading,
    error,
    refetch: fetchTasks,
    createTask,
    updateTask,
    deleteTask,
  };
}
