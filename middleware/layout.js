export default function setLayout(req, res, next) {
  if (req.originalUrl.startsWith('/auth')) {
    res.locals.layout = 'layouts/layout-auth';
    return next();
  } else if (req.originalUrl.startsWith('/admin')) {
    res.locals.layout =  'layouts/admin';   // admin has its own full HTML
    return next();
  } else if (req.originalUrl.startsWith('/editor')) {
    res.locals.layout = 'layouts/layout-editor';
    return next();
  } else if (req.originalUrl.startsWith('/detect')) {
    res.locals.layout = false;   // ← detect has its own standalone HTML
    return next();
  }else if (req.originalUrl.startsWith('/profile')) {
    res.locals.layout = 'layouts/layout-news';
    return next();
  } else {
    res.locals.layout = 'layouts/layout-news';
    next();
  }
}
 

