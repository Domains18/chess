
function App() {

  return (
    <div className="bg-gray-200 ">
      <div className="flex justify-between p-4">
        <span className="text-black ">awsome chess game</span>
        <div>
          <button className="underline cursor-pointer">
            history
          </button>
        </div>
        {/* user details and the score */}
        <div className="flex items-center space-x-4">
          <span className="text-black">User: John Doe</span>
          <span className="text-black">Score: 1200</span>
        </div>
        </div>
    </div>
  )
}

export default App
