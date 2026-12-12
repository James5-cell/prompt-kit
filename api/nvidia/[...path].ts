export default {
  fetch() {
    return Response.json({ error: 'NVIDIA route not found.' }, { status: 404 });
  },
};
