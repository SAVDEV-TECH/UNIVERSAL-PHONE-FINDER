package com.savdevtech.universalphonefinder

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.lifecycle.viewmodel.compose.viewModel
import com.savdevtech.universalphonefinder.state.FinderViewModel
import com.savdevtech.universalphonefinder.ui.navigation.UniversalPhoneFinderApp
import com.savdevtech.universalphonefinder.ui.theme.UniversalPhoneFinderTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            UniversalPhoneFinderTheme {
                val viewModel: FinderViewModel = viewModel()
                UniversalPhoneFinderApp(viewModel = viewModel)
            }
        }
    }
}
