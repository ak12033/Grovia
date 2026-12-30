import { Link } from "react-router-dom";

const NotFound = () => {
  return (
    <div className="min-h-screen bg-app-cream flex-center px-4">
      <div className="text-center">
        <h1 className="text-2xl font-semibold text-app-green mb-2">
          Page not found
        </h1>
        <p className="text-sm text-app-text-light mb-4">
          The page you're looking for doesn't exist.
        </p>
        <Link
          to="/"
          className="inline-flex px-5 py-2.5 bg-app-green text-white text-sm font-medium rounded-xl hover:bg-app-green-light transition-colors"
        >
          Go to Home
        </Link>
      </div>
    </div>
  );
};

export default NotFound;
