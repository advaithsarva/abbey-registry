

import os

from flask       import Flask, request, jsonify
from flask_cors  import CORS          # allows Node.js to call this
from search      import search_artworks  # our search logic
from dotenv      import load_dotenv   # reads .env file

# Load environment variables (.env file)
load_dotenv('../.env')

# Create the Flask app
app = Flask(__name__)

# Only the Node backend and the page it serves need to call this. CORS(app)
# with no arguments allows every origin on the internet to read the endpoint,
# which is a wider door than this service has any use for.
CORS(app, origins=os.environ.get(
    'NLP_ALLOWED_ORIGINS', 'http://localhost:3000,http://127.0.0.1:3000'
).split(','))


@app.route('/search', methods=['GET'])
def search():
    """
    Main search endpoint.
    The Node.js backend calls this URL with the user's query.

    Example call:  GET http://localhost:5000/search?q=yellow+flower
    Returns:       JSON list of matching artworks, sorted by score
    """

    # Get the query from the URL  (?q=...)
    query = request.args.get('q', '').strip()

    # If nothing was typed, return an error
    if not query:
        return jsonify({
            'success': False,
            'error':   'No query provided'
        }), 400

    # Run our search function
    results = search_artworks(query)

    # Return results as JSON
    return jsonify({
        'success': True,
        'query':   query,
        'count':   len(results),
        'results': results
    })



@app.route('/health', methods=['GET'])
def health():
    """
    Simple health check.
    Node.js pings this to check if the Python service is running.
    Returns: { "status": "ok" }
    """
    return jsonify({ 'status': 'ok', 'service': 'Abbey NLP Search' })



# START THE SERVER

if __name__ == '__main__':
    # debug=True serves the Werkzeug debugger, which is an interactive Python
    # console over HTTP. Paired with host='0.0.0.0' that console was reachable
    # from anywhere on the network, while the banner below claimed localhost.
    # Both are now off unless someone sets them deliberately.
    host  = os.environ.get('HOST', '127.0.0.1')
    port  = int(os.environ.get('PORT', 5000))
    debug = os.environ.get('FLASK_DEBUG') == '1'

    print('='*50)
    print('  Abbey NLP Search Service')
    print(f'  Running on http://{host}:{port}')
    print('  Press CTRL+C to stop')
    print('='*50)
    app.run(host=host, port=port, debug=debug)
